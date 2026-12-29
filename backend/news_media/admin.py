from django import forms
from django.conf import settings
from django.contrib import admin
from django.urls import reverse

from . import services
from .models import NewsVideo


class VideoUploadWidget(forms.TextInput):
    """Uploads the video in chunks before the form is saved; the form only carries its id."""

    input_type = 'hidden'
    is_hidden = False  # it is hidden only as an input: the row and its label must stay visible
    template_name = 'news_media/video_upload_widget.html'
    current_video = None

    def get_context(self, name, value, attrs):
        context = super().get_context(name, value, attrs)
        context.update(
            upload_url=reverse('video-upload-start'),
            video=self.current_video,
            max_bytes=settings.NEWS_VIDEO_MAX_BYTES,
            accept=','.join(services.ALLOWED_EXTENSIONS),
        )
        return context


class NewsVideoForm(forms.ModelForm):
    request_user = None  # set by the inline

    video_upload = forms.UUIDField(label='Video', required=False, widget=VideoUploadWidget)

    class Meta:
        model = NewsVideo
        fields = ('video_upload', 'use_as_cover', 'poster')

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self.upload = None
        if self.instance.pk:
            self.fields['video_upload'].widget.current_video = self.instance

    def clean_video_upload(self):
        upload_id = self.cleaned_data['video_upload']
        if upload_id:
            self.upload = services.get_finished_upload(self.request_user, upload_id)
            if self.upload is None and not services.is_already_attached(
                getattr(self.instance, 'news', None) if self.instance.news_id else None, upload_id
            ):
                raise forms.ValidationError('The uploaded video was not found. Please choose the file again.')
        return upload_id

    def clean(self):
        cleaned = super().clean()
        if not self.instance.pk and not self.upload and 'video_upload' not in self.errors:
            self.add_error('video_upload', 'Please choose a video first.')
        return cleaned

    def save(self, commit=True):
        if self.upload:
            services.fill_from_upload(self.instance, self.upload)
            if 'poster' not in self.changed_data:
                self.instance.poster = None  # the old picture belongs to the old video
        video = super().save(commit)
        if self.upload:
            if commit:
                self.upload.delete()
            else:
                video._finished_upload = self.upload
        return video


class NewsVideoInline(admin.StackedInline):
    model = NewsVideo
    form = NewsVideoForm
    extra = 1
    max_num = 1
    verbose_name_plural = 'Video'

    def get_formset(self, request, obj=None, **kwargs):
        formset = super().get_formset(request, obj, **kwargs)
        formset.form.request_user = request.user  # a new form class is built for every request
        return formset
