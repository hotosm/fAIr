from unittest.mock import patch

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from shared.throttles import FileRateThrottle


@pytest.mark.parametrize(
    "path",
    [
        "datasets/1/labels.geojson",
        "datasets/1/layers.qlr",
        "predictions/1/layers.qlr",
        "predictions/1/result.geojson",
        "predictions/1/result.parquet",
        "predictions/1/result.pmtiles",
        "stac-assets/datasets/trees/labels/",
        "artifacts/bucket/key",
    ],
)
def test_file_links_follow_the_file_rate_and_no_other(anon_client: APIClient, db, path) -> None:
    cache.clear()
    with patch.dict(FileRateThrottle.THROTTLE_RATES, {"files": "0/min"}):
        refused = anon_client.get(f"/api/v1/{path}")
    with patch.dict(FileRateThrottle.THROTTLE_RATES, {"anon": "0/min", "files": "9/min"}):
        served = anon_client.get(f"/api/v1/{path}")
    cache.clear()

    assert refused.status_code == 429
    assert served.status_code == 404
