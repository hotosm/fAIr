from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

import pytest
from rest_framework.test import APIClient

from accounts.models import OsmUser
from predictions.models import Prediction
from shared.enums import Visibility
from shared.storage import StoragePaths


def _map_request(
    user: OsmUser, *, visibility: str, results_ready: bool = True, run_id: str = "run-1"
) -> Prediction:
    return Prediction.objects.create(
        zenml_run_id=run_id,
        local_model_stac_id="m-uuid",
        imagery={"image": "https://t/{z}/{x}/{y}.png"},
        primary_input="image",
        geometry={"type": "Polygon", "coordinates": [[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]]},
        zoom=19,
        status="completed",
        results_ready=results_ready,
        visibility=visibility,
        user=user,
    )


def _input_url(client, prediction: Prediction) -> str:
    return client.get(f"/api/v1/predictions/{prediction.id}/result/").json()["input_url"]


def _path_and_token(url: str) -> tuple[str, str]:
    parsed = urlparse(url)
    return parsed.path, parse_qs(parsed.query)["token"][0]


@pytest.mark.django_db
@patch("shared.storage.presigned_get_url", return_value="https://signed.example/result")
def test_the_owner_gets_a_stable_link_that_redirects_without_signing_in(
    mock_presign, client, anon_client, user
) -> None:
    prediction = _map_request(user, visibility=Visibility.PRIVATE)

    path, token = _path_and_token(_input_url(client, prediction))
    response = anon_client.get(path, {"token": token})

    assert path == f"/api/v1/predictions/{prediction.id}/result.geojson"
    assert response.status_code == 302
    assert response["Location"] == "https://signed.example/result"
    assert mock_presign.call_args.args == (StoragePaths.prediction_geojson_key(prediction.id),)


@pytest.mark.django_db
@pytest.mark.parametrize("results_ready", [True, False])
@pytest.mark.parametrize("token", [None, "", "forged"])
def test_a_private_map_request_needs_its_signed_token(
    anon_client, user, token, results_ready
) -> None:
    prediction = _map_request(user, visibility=Visibility.PRIVATE, results_ready=results_ready)
    params = {} if token is None else {"token": token}

    response = anon_client.get(f"/api/v1/predictions/{prediction.id}/result.geojson", params)

    assert response.status_code == 404


@pytest.mark.django_db
def test_a_private_map_request_answers_like_an_unknown_one(anon_client, user) -> None:
    prediction = _map_request(user, visibility=Visibility.PRIVATE)

    private = anon_client.get(f"/api/v1/predictions/{prediction.id}/result.geojson")
    unknown = anon_client.get(f"/api/v1/predictions/{prediction.id + 1}/result.geojson")

    assert private.status_code == unknown.status_code == 404
    assert private.content == unknown.content


@pytest.mark.django_db
def test_a_token_for_one_map_request_does_not_open_another(client, anon_client, user) -> None:
    first = _map_request(user, visibility=Visibility.PRIVATE)
    second = _map_request(user, visibility=Visibility.PRIVATE, run_id="run-2")

    _, token = _path_and_token(_input_url(client, first))
    response = anon_client.get(f"/api/v1/predictions/{second.id}/result.geojson", {"token": token})

    assert response.status_code == 404


@pytest.mark.django_db
@patch("shared.storage.presigned_get_url", return_value="https://signed.example/result")
def test_a_public_map_request_redirects_without_a_token(mock_presign, anon_client, user) -> None:
    prediction = _map_request(user, visibility=Visibility.PUBLIC)

    response = anon_client.get(f"/api/v1/predictions/{prediction.id}/result.geojson")

    assert response.status_code == 302
    assert response["Location"] == "https://signed.example/result"


@pytest.mark.django_db
def test_the_link_is_409_until_the_result_is_ready(client, anon_client, user) -> None:
    ready = _map_request(user, visibility=Visibility.PRIVATE)
    _, token = _path_and_token(_input_url(client, ready))
    Prediction.objects.filter(pk=ready.pk).update(results_ready=False)

    response = anon_client.get(f"/api/v1/predictions/{ready.id}/result.geojson", {"token": token})

    assert response.status_code == 409


@pytest.mark.django_db
def test_the_link_is_404_once_the_map_request_is_deleted(client, anon_client, user) -> None:
    prediction = _map_request(user, visibility=Visibility.PRIVATE)
    path, token = _path_and_token(_input_url(client, prediction))
    prediction.delete()

    response = anon_client.get(path, {"token": token})

    assert response.status_code == 404


@pytest.mark.django_db
def test_only_the_owner_and_admins_get_the_stable_link(
    client, admin_client, anon_client, user, other_user
) -> None:
    prediction = _map_request(user, visibility=Visibility.PUBLIC)
    url = f"/api/v1/predictions/{prediction.id}/result/"

    assert "input_url" in client.get(url).json()
    assert "input_url" in admin_client.get(url).json()
    assert "input_url" not in anon_client.get(url).json()
    other_client = APIClient()
    other_client.force_authenticate(user=other_user)
    assert "input_url" not in other_client.get(url).json()


@pytest.mark.django_db
def test_only_the_owner_and_admins_see_a_result_token_in_params(
    client, admin_client, anon_client, other_user, user
) -> None:
    linked = "https://api.example/api/v1/predictions/7/result.geojson?token=secret"
    prediction = _map_request(user, visibility=Visibility.PUBLIC)
    prediction.params = {"buildings_geojson_uri": linked, "confidence_threshold": 0.5}
    prediction.save(update_fields=["params"])
    other_client = APIClient()
    other_client.force_authenticate(user=other_user)
    detail = f"/api/v1/predictions/{prediction.id}/"

    def params(api: APIClient) -> dict:
        return api.get(detail).json()["params"]

    assert params(client)["buildings_geojson_uri"] == linked
    assert params(admin_client)["buildings_geojson_uri"] == linked
    listed = other_client.get("/api/v1/predictions/").json()["results"]
    in_list = next(p for p in listed if p["id"] == prediction.id)
    assert in_list["params"]["buildings_geojson_uri"] == (
        "https://api.example/api/v1/predictions/7/result.geojson"
    )
    for api in (other_client, anon_client):
        assert params(api) == {
            "buildings_geojson_uri": "https://api.example/api/v1/predictions/7/result.geojson",
            "confidence_threshold": 0.5,
        }
    prediction.refresh_from_db()
    assert prediction.params["buildings_geojson_uri"] == linked
