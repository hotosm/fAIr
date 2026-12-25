from django.urls import include, path
from rest_framework import routers

from shared.storage import StoragePaths
from shared.throttles import FileRateThrottle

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
    path(
        "predictions/<int:pk>/result.parquet",
        PredictionViewSet.as_view({"get": "result_file"}, throttle_classes=[FileRateThrottle]),
        {"key_builder": StoragePaths.prediction_geoparquet_key},
        name="prediction-result-parquet",
    ),
    path(
        "predictions/<int:pk>/result.pmtiles",
        PredictionViewSet.as_view({"get": "result_file"}, throttle_classes=[FileRateThrottle]),
        {"key_builder": StoragePaths.prediction_pmtiles_key},
        name="prediction-result-pmtiles",
    ),
    path(
        "predictions/<int:pk>/layers.qlr",
        PredictionViewSet.as_view({"get": "qgis_layers"}, throttle_classes=[FileRateThrottle]),
        name="prediction-layers-qlr",
    ),
    path("", include(router.urls)),
]
