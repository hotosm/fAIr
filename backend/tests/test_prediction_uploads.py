import json
import re
from unittest.mock import MagicMock, patch

import pytest
from botocore.exceptions import ClientError
from django.conf import settings
from django.core.files.uploadedfile import SimpleUploadedFile

from rest_framework.parsers import MultiPartParser

from predictions.serializers import PREDICTION_INPUT_MAX_BYTES

UPLOADS = "/api/v1/predictions/uploads/"
FOOTPRINTS = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "properties": {"building": "yes"},
            "geometry": {
                "type": "Polygon",
                "coordinates": [
                    [[85.148, 27.924], [85.149, 27.924], [85.149, 27.925], [85.148, 27.924]]
                ],
            },
        }
    ],
}


def _upload(content: bytes, name: str = "footprints.geojson") -> dict:
    return {"file": SimpleUploadedFile(name, content, content_type="application/geo+json")}


@pytest.fixture
def s3():
    fake = MagicMock()
    with patch.object(settings, "S3_CLIENT", fake):
        yield fake


def test_upload_stores_the_collection_and_returns_its_api_url(client, s3, settings) -> None:
    settings.API_BASE_URL = "https://api.example/api/v1"
    response = client.post(UPLOADS, _upload(json.dumps(FOOTPRINTS).encode()), format="multipart")

    assert response.status_code == 201
    url = response.json()["url"]
    match = re.fullmatch(
        r"https://api\.example/api/v1/predictions/uploads/([0-9a-f-]{36})\.geojson", url
    )
    assert match
    stored = s3.put_object.call_args.kwargs
    assert stored["Bucket"] == settings.BUCKET_NAME
    assert stored["Key"].endswith(f"predict/uploads/{match[1]}.geojson")
    assert stored["ContentType"] == "application/geo+json"
    assert json.loads(stored["Body"]) == FOOTPRINTS


def test_upload_needs_a_signed_in_user(anon_client, s3) -> None:
    response = anon_client.post(
        UPLOADS, _upload(json.dumps(FOOTPRINTS).encode()), format="multipart"
    )

    assert response.status_code in {401, 403}
    s3.put_object.assert_not_called()


@pytest.mark.parametrize(
    "content",
    [
        pytest.param(b"\xff\xfe not text", id="not utf-8"),
        pytest.param(b"<html></html>", id="not json"),
        pytest.param(json.dumps(FOOTPRINTS["features"][0]).encode(), id="a feature"),
        pytest.param(json.dumps({"type": "FeatureCollection"}).encode(), id="no features"),
        pytest.param(
            json.dumps({"type": "FeatureCollection", "features": [{"type": "Point"}]}).encode(),
            id="not a feature",
        ),
        pytest.param(
            json.dumps(
                {
                    "type": "FeatureCollection",
                    "features": [
                        {"type": "Feature", "geometry": {"type": "Polygon", "coordinates": "x"}}
                    ],
                }
            ).encode(),
            id="broken geometry",
        ),
        pytest.param(
            json.dumps(
                {"type": "FeatureCollection", "features": [{"type": "Feature", "geometry": None}]}
            ).encode(),
            id="no geometry",
        ),
        pytest.param(
            b'{"type": "FeatureCollection", "features": ' + b"[" * 100_000 + b"]" * 100_000 + b"}",
            id="nested too deep",
        ),
        pytest.param(b'{"type": "FeatureCollection", "n": ' + b"9" * 5000 + b"}", id="huge number"),
        pytest.param(b'{"type": "FeatureCollection", "features": [], "n": NaN}', id="nan"),
        pytest.param(
            json.dumps(
                {
                    "type": "FeatureCollection",
                    "features": [{"type": "Feature", "geometry": {"type": "Banana"}}],
                }
            ).encode(),
            id="unknown geometry type",
        ),
    ],
)
def test_upload_rejects_anything_but_a_geojson_feature_collection(client, s3, content) -> None:
    response = client.post(UPLOADS, _upload(content), format="multipart")

    assert response.status_code == 400
    assert "file" in response.json()["error"]["details"]
    s3.put_object.assert_not_called()


def test_upload_rejects_a_file_over_the_size_limit(client, s3) -> None:
    padding = b" " * (PREDICTION_INPUT_MAX_BYTES + 1 - len(json.dumps(FOOTPRINTS)))
    content = json.dumps(FOOTPRINTS).encode() + padding

    response = client.post(UPLOADS, _upload(content), format="multipart")

    assert response.status_code == 400
    assert "larger than" in response.json()["error"]["details"]["file"][0]
    s3.put_object.assert_not_called()


def test_upload_rejects_an_oversized_body_before_reading_it(client, s3) -> None:
    with patch.object(MultiPartParser, "parse") as parse:
        response = client.post(
            UPLOADS,
            _upload(b" " * (PREDICTION_INPUT_MAX_BYTES + 128 * 1024)),
            format="multipart",
        )

    assert response.status_code == 400
    assert "larger than" in response.json()["error"]["details"]["file"][0]
    parse.assert_not_called()
    s3.put_object.assert_not_called()


def test_upload_accepts_a_file_with_a_byte_order_mark(client, s3) -> None:
    response = client.post(
        UPLOADS, _upload(b"\xef\xbb\xbf" + json.dumps(FOOTPRINTS).encode()), format="multipart"
    )

    assert response.status_code == 201


def test_upload_accepts_a_file_at_the_size_limit(client, s3) -> None:
    padding = b" " * (PREDICTION_INPUT_MAX_BYTES - len(json.dumps(FOOTPRINTS)))

    response = client.post(
        UPLOADS, _upload(json.dumps(FOOTPRINTS).encode() + padding), format="multipart"
    )

    assert response.status_code == 201


@pytest.mark.django_db
@patch("shared.storage.presigned_get_url", return_value="https://signed.example/obj")
def test_uploaded_file_url_redirects_to_a_presigned_download(mock_presign, anon_client, s3) -> None:
    upload_id = "6f1c0b7e-3d2a-4b8e-9c1f-2a3b4c5d6e7f"

    response = anon_client.get(f"{UPLOADS}{upload_id}.geojson")

    assert response.status_code == 302
    assert response["Location"] == "https://signed.example/obj"
    key = mock_presign.call_args.args[0]
    assert key.endswith(f"predict/uploads/{upload_id}.geojson")
    assert s3.head_object.call_args.kwargs["Key"] == key


@pytest.mark.django_db
def test_uploaded_file_url_is_404_when_the_upload_is_missing(anon_client, s3) -> None:
    s3.head_object.side_effect = ClientError({"Error": {"Code": "404"}}, "HeadObject")

    response = anon_client.get(f"{UPLOADS}6f1c0b7e-3d2a-4b8e-9c1f-2a3b4c5d6e7f.geojson")

    assert response.status_code == 404


@pytest.mark.django_db
def test_uploaded_file_url_raises_other_storage_errors(anon_client, s3) -> None:
    s3.head_object.side_effect = ClientError({"Error": {"Code": "AccessDenied"}}, "HeadObject")

    with pytest.raises(ClientError):
        anon_client.get(f"{UPLOADS}6f1c0b7e-3d2a-4b8e-9c1f-2a3b4c5d6e7f.geojson")


@pytest.mark.django_db
def test_uploaded_file_url_takes_only_a_uuid(anon_client, s3) -> None:
    response = anon_client.get(f"{UPLOADS}..%2F..%2Fsecrets.geojson")

    assert response.status_code == 404
    s3.head_object.assert_not_called()
