from django.urls import include, path
from rest_framework import routers

from .views import (
    PredictionInputDownloadView,
    PredictionInputUploadView,
    PredictionResultInputView,
    PredictionViewSet,
)

router = routers.DefaultRouter()
router.register(r"predictions", PredictionViewSet)

urlpatterns = [
    path("predictions/uploads/", PredictionInputUploadView.as_view(), name="prediction-uploads"),
    path(
        "predictions/uploads/<uuid:upload_id>.geojson",
        PredictionInputDownloadView.as_view(),
        name="prediction-upload",
    ),
    path(
        "predictions/<int:pk>/result.geojson",
        PredictionResultInputView.as_view(),
        name="prediction-result-input",
    ),
    path("", include(router.urls)),
]
