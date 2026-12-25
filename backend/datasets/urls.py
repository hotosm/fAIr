from django.urls import include, path
from rest_framework import routers

from shared.throttles import FileRateThrottle

from .views import AOIViewSet, DatasetViewSet, GenerateGpxView

router = routers.DefaultRouter()
router.register(r"datasets", DatasetViewSet)
router.register(r"aois", AOIViewSet)

urlpatterns = [
    path(
        "datasets/<int:pk>/labels.geojson",
        DatasetViewSet.as_view({"get": "labels_geojson"}, throttle_classes=[FileRateThrottle]),
        name="dataset-labels-geojson",
    ),
    path(
        "datasets/<int:pk>/layers.qlr",
        DatasetViewSet.as_view({"get": "qgis_layers"}, throttle_classes=[FileRateThrottle]),
        name="dataset-layers-qlr",
    ),
    path("", include(router.urls)),
    path("aois/gpx/<int:aoi_id>/", GenerateGpxView.as_view(), name="aoi-gpx"),
]
