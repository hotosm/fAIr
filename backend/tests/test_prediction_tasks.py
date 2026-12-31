import time
from pathlib import Path
from unittest.mock import patch

import pytest
from django.conf import settings
from django.db import connection, connections
from django.test import override_settings
from django_tasks_db.models import DBTaskResult
from upath import UPath

from accounts.models import OsmUser
from predictions.models import Prediction
from fair.zenml.runs import LogEntry

from predictions.pipeline import _download_input_tiles
from predictions.tasks import (
    MAX_POST_RUN_ATTEMPTS,
    materialize_prediction_input,
    submit_prediction,
    sync_prediction_status,
)
from shared.enums import PipelineRunStatus, PredictionStage

_TILEJSON_URL = "https://imagery.example.com/WebMercatorQuad/tilejson.json?assets=visual"
_SQUARE = {
    "type": "Polygon",
    "coordinates": [[[85.5, 27.6], [85.502, 27.6], [85.502, 27.602], [85.5, 27.602], [85.5, 27.6]]],
}


@pytest.fixture
def prediction(db) -> Prediction:
    user = OsmUser.objects.create(osm_id=11, username="dana")
    return Prediction.objects.create(
        local_model_stac_id="dinov3s-buildings",
        imagery={"image": _TILEJSON_URL},
        primary_input="image",
        geometry=_SQUARE,
        zoom=19,
        user=user,
    )


@override_settings(
    TASKS={"default": {"BACKEND": "django_tasks.backends.immediate.ImmediateBackend"}}
)
@patch("predictions.tasks.get_master_client")
@patch("predictions.tasks.remove_dir")
def test_failed_submission_marks_prediction_failed_and_deletes_its_tiles(
    mock_remove, _client, prediction: Prediction
) -> None:
    with patch("predictions.tasks.submit_map_request", side_effect=RuntimeError("no tiles")):
        submit_prediction.enqueue(prediction_id=prediction.id)

    prediction.refresh_from_db()
    assert prediction.status == PipelineRunStatus.FAILED
    assert prediction.error == "RuntimeError: no tiles"
    mock_remove.assert_called_once()


@override_settings(
    TASKS={"default": {"BACKEND": "django_tasks.backends.immediate.ImmediateBackend"}}
)
@patch("predictions.tasks.get_master_client")
@patch("predictions.tasks.remove_dir", side_effect=OSError("still exists after delete"))
def test_failed_submission_survives_a_refused_tile_delete(_, _client, prediction: Prediction) -> None:
    with patch("predictions.tasks.submit_map_request", side_effect=RuntimeError("no tiles")):
        submit_prediction.enqueue(prediction_id=prediction.id)

    prediction.refresh_from_db()
    assert prediction.status == PipelineRunStatus.FAILED
    assert prediction.error == "RuntimeError: no tiles"


class _DownloadRequested(Exception):
    pass


def test_tilejson_input_requests_tilejson_resolution_and_at_least_one_tile(
    prediction: Prediction,
) -> None:
    requested: dict = {}

    async def download_tiles(**kwargs) -> str:
        requested.update(kwargs)
        raise _DownloadRequested

    with (
        patch("geomltoolkits.downloader.tms.download_tiles", download_tiles),
        pytest.raises(_DownloadRequested),
    ):
        materialize_prediction_input(prediction)

    assert requested["is_tilejson"] is True
    assert requested["max_failures"] == 3


def test_a_tile_size_is_requested_from_the_tile_server(prediction: Prediction) -> None:
    prediction.tile_size = settings.TILE_SIZE_MIN
    requested: dict = {}

    async def download_tiles(**kwargs) -> str:
        requested.update(kwargs)
        raise _DownloadRequested

    with (
        patch("geomltoolkits.downloader.tms.download_tiles", download_tiles),
        pytest.raises(_DownloadRequested),
    ):
        materialize_prediction_input(prediction)

    assert requested["tms"] == f"{_TILEJSON_URL}&tilesize={settings.TILE_SIZE_MIN}"
    assert requested["is_tilejson"] is True


def test_a_tile_of_another_size_fails_the_prediction_download(tmp_path: Path) -> None:
    import mercantile
    import numpy as np
    import rasterio
    from rasterio.transform import from_bounds

    size = settings.TILE_SIZE_MIN
    chips = tmp_path / "chips"
    chips.mkdir()
    profile = {"driver": "GTiff", "width": size, "height": size, "count": 3, "dtype": "uint8"}
    profile |= {"crs": "EPSG:4326", "transform": from_bounds(*mercantile.bounds(1, 2, 19), size, size)}
    with rasterio.open(chips / "OAM-1-2-19.tif", "w", **profile) as chip:
        chip.write(np.zeros((3, size, size), dtype="uint8"))

    async def download_tiles(**kwargs) -> str:
        return str(chips)

    with (
        patch("geomltoolkits.downloader.tms.download_tiles", download_tiles),
        pytest.raises(RuntimeError, match=f"not {size * 2}x{size * 2}"),
    ):
        _download_input_tiles(_TILEJSON_URL, 19, size * 2, _SQUARE, 1, tmp_path)


def test_aoi_without_a_whole_tile_fails_before_downloading(prediction: Prediction) -> None:
    prediction.geometry = {
        "type": "Polygon",
        "coordinates": [
            [[85.5, 27.6], [85.5001, 27.6], [85.5001, 27.6001], [85.5, 27.6001], [85.5, 27.6]]
        ],
    }

    with pytest.raises(ValueError, match="covers no whole tile"):
        materialize_prediction_input(prediction)


@override_settings(FAIR_BACKEND_IMAGE="ghcr.io/hotosm/fair/api:test")
def test_submit_hands_the_download_and_the_params_to_the_pipeline(prediction: Prediction) -> None:
    prediction.params = {"confidence_threshold": 0.3}
    prediction.save(update_fields=["params"])
    with (
        patch("predictions.tasks.get_master_client"),
        patch("predictions.tasks.submit_map_request", return_value="run-1") as submit,
        patch("predictions.tasks.sync_prediction_status"),
    ):
        submit_prediction.call(prediction_id=prediction.id)

    kwargs = submit.call_args.kwargs
    assert kwargs["params"] == {"confidence_threshold": 0.3}
    assert kwargs["imagery"] == {"image": _TILEJSON_URL}
    assert kwargs["zoom"] == 19
    assert kwargs["backend_image"] == "ghcr.io/hotosm/fair/api:test"
    assert kwargs["prefixes"]["image"].endswith(f"/{prediction.id}/input/image")
    prediction.refresh_from_db()
    assert prediction.zenml_run_id == "run-1"


def _post_pre_prediction(prediction: Prediction) -> Prediction:
    prediction.imagery = {
        "post": "https://tiles.example/post/{z}/{x}/{y}",
        "pre": "https://tiles.example/pre/{z}/{x}/{y}",
    }
    prediction.primary_input = "post"
    prediction.save(update_fields=["imagery", "primary_input"])
    return prediction


def _write_tile(path: Path, kind: str, input_name: str) -> None:
    import mercantile
    import numpy as np
    import rasterio
    from rasterio.enums import ColorInterp
    from rasterio.transform import from_bounds

    pixels = np.full((4, 4, 4), 128, dtype="uint8")
    pixels[3] = 255
    if kind == "transparent":
        pixels[3] = 0
    elif kind == "black":
        pixels[:3] = 0
    profile = {"driver": "GTiff", "width": 4, "height": 4, "count": 4, "dtype": "uint8"}
    profile |= {"crs": "EPSG:4326", "transform": from_bounds(*mercantile.bounds(1, 1, 19), 4, 4)}
    if kind == "nodata":
        pixels = pixels[:3]
        profile |= {"count": 3, "nodata": 128}
    path.parent.mkdir(parents=True, exist_ok=True)
    with rasterio.open(path, "w", **profile) as tile:
        tile.write(pixels)
        tile.update_tags(input=input_name)
        if kind != "nodata":
            tile.colorinterp = [ColorInterp.red, ColorInterp.green, ColorInterp.blue, ColorInterp.alpha]


def _downloads_by_url(tmp_path: Path, tiles_by_input: dict[str, dict[str, str]]):
    def download(url: str, *args) -> dict[str, Path]:
        name = "post" if "/post/" in url else "pre"
        files = {}
        for tile, kind in tiles_by_input[name].items():
            files[tile] = tmp_path / name / tile
            if tile.endswith(".tif"):
                _write_tile(files[tile], kind, name)
            else:
                files[tile].write_text(kind)
        return files

    return download


def _in_memory(uri: str) -> UPath:
    return UPath(f"memory://{uri.split('://', 1)[1]}")


def test_each_input_stages_only_the_tiles_every_input_has(prediction: Prediction, tmp_path: Path) -> None:
    tiles = {
        "post": {"OAM-1-1-19.tif": "visible", "OAM-2-1-19.tif": "visible"},
        "pre": {"OAM-1-1-19.tif": "visible"},
    }
    with (
        patch("predictions.pipeline._download_input_tiles", side_effect=_downloads_by_url(tmp_path, tiles)),
        patch("predictions.pipeline.UPath", side_effect=_in_memory),
    ):
        chips_by_input = materialize_prediction_input(_post_pre_prediction(prediction))

    assert set(chips_by_input) == {"post", "pre"}
    for name, prefix in chips_by_input.items():
        assert prefix.endswith(f"/input/{name}")
        staged = UPath(prefix) / "OAM-1-1-19.tif"
        assert staged.read_bytes() == (tmp_path / name / "OAM-1-1-19.tif").read_bytes()
        assert not (UPath(prefix) / "OAM-2-1-19.tif").exists()


def test_inputs_without_a_shared_tile_fail_before_staging(prediction: Prediction, tmp_path: Path) -> None:
    tiles = {"post": {"OAM-1-1-19.tif": "visible"}, "pre": {"OAM-2-1-19.tif": "visible"}}
    with (
        patch("predictions.pipeline._download_input_tiles", side_effect=_downloads_by_url(tmp_path, tiles)),
        patch("predictions.pipeline.UPath", side_effect=_in_memory),
        pytest.raises(RuntimeError, match="no tile has imagery for every input"),
    ):
        materialize_prediction_input(_post_pre_prediction(prediction))


def test_tiles_blank_in_any_input_are_not_staged(prediction: Prediction, tmp_path: Path) -> None:
    visible = {"OAM-1-1-19.tif": "visible", "OAM-1-1-19.tif.aux.xml": "<sidecar/>"}
    tiles = {
        "post": visible
        | {
            "OAM-2-1-19.tif": "transparent",
            "OAM-2-1-19.tif.aux.xml": "<sidecar/>",
            "OAM-3-1-19.tif": "black",
            "OAM-4-1-19.tif": "visible",
        },
        "pre": visible
        | {
            "OAM-2-1-19.tif": "visible",
            "OAM-2-1-19.tif.aux.xml": "<sidecar/>",
            "OAM-3-1-19.tif": "visible",
            "OAM-4-1-19.tif": "nodata",
        },
    }
    with (
        patch("predictions.pipeline._download_input_tiles", side_effect=_downloads_by_url(tmp_path, tiles)),
        patch("predictions.pipeline.UPath", side_effect=_in_memory),
    ):
        chips_by_input = materialize_prediction_input(_post_pre_prediction(prediction))

    for prefix in chips_by_input.values():
        staged = {path.name for path in UPath(prefix).iterdir()}
        assert staged == {"OAM-1-1-19.tif", "OAM-1-1-19.tif.aux.xml"}


def test_an_area_with_only_blank_tiles_fails_before_staging(prediction: Prediction, tmp_path: Path) -> None:
    tiles = {"post": {"OAM-1-1-19.tif": "black"}, "pre": {"OAM-1-1-19.tif": "transparent"}}
    with (
        patch("predictions.pipeline._download_input_tiles", side_effect=_downloads_by_url(tmp_path, tiles)),
        patch("predictions.pipeline.UPath", side_effect=_in_memory),
        pytest.raises(RuntimeError, match="no tile has imagery for every input"),
    ):
        materialize_prediction_input(_post_pre_prediction(prediction))


@patch("predictions.tasks.delete_input_tiles")
@patch("shared.run_endpoints.fetch_step_logs", return_value=[])
@patch(
    "shared.run_endpoints.fetch_run_logs",
    return_value=[
        LogEntry(level="20", message="Node `run_inference` started (status: running)"),
        LogEntry(level="40", message="Job for step `run_inference` failed: exit_code=137"),
        LogEntry(level="40", message="The following steps failed: run_inference"),
    ],
)
@patch("predictions.tasks.get_run_status", return_value=PipelineRunStatus.FAILED)
def test_a_failed_run_records_the_first_error_zenml_logged(
    _status, _logs, _step_logs, _delete, prediction: Prediction
) -> None:
    Prediction.objects.filter(pk=prediction.pk).update(zenml_run_id="run-1", status="running")

    sync_prediction_status.call(prediction_id=prediction.pk)

    prediction.refresh_from_db()
    assert prediction.status == PipelineRunStatus.FAILED
    assert prediction.error == "Job for step `run_inference` failed: exit_code=137"


@patch("predictions.tasks.delete_input_tiles")
@patch(
    "shared.run_endpoints.fetch_run_logs",
    side_effect=RuntimeError("active ZenML stack has no log_store; cannot fetch run logs."),
)
@patch("predictions.tasks.get_run_status", return_value=PipelineRunStatus.FAILED)
def test_a_failed_run_without_readable_logs_says_so_and_still_cleans_up(
    _status, _logs, delete, prediction: Prediction
) -> None:
    Prediction.objects.filter(pk=prediction.pk).update(zenml_run_id="run-1", status="running")

    sync_prediction_status.call(prediction_id=prediction.pk)

    prediction.refresh_from_db()
    assert prediction.error == "Run failed; its logs could not be read: active ZenML stack has no log_store; cannot fetch run logs."
    delete.assert_called_once()


@patch("predictions.tasks.get_run_status", side_effect=ConnectionError("ZenML server unreachable"))
def test_a_poll_that_cannot_reach_zenml_keeps_the_next_poll_queued(_status, prediction: Prediction) -> None:
    Prediction.objects.filter(pk=prediction.pk).update(zenml_run_id="run-1", status="running")

    with pytest.raises(ConnectionError):
        sync_prediction_status.call(prediction_id=prediction.pk)

    queued = DBTaskResult.objects.filter(
        task_path=sync_prediction_status.module_path, status="READY", args_kwargs__kwargs={"prediction_id": prediction.pk}
    )
    assert queued.count() == 1


@patch("predictions.tasks.delete_input_tiles")
@patch("predictions.tasks.run_is_gone", return_value=True)
@patch("predictions.tasks.get_run_status", side_effect=KeyError("No pipeline run with this ID found"))
def test_a_run_zenml_no_longer_has_is_marked_failed_and_polling_stops(
    _status, _gone, delete, prediction: Prediction
) -> None:
    Prediction.objects.filter(pk=prediction.pk).update(zenml_run_id="run-1", status="running")

    sync_prediction_status.call(prediction_id=prediction.pk)
    sync_prediction_status.call(prediction_id=prediction.pk)

    prediction.refresh_from_db()
    assert prediction.status == PipelineRunStatus.FAILED
    assert prediction.error == "The pipeline run no longer exists in ZenML."
    assert _status.call_count == 1
    delete.assert_called_once()


@patch("predictions.tasks.delete_input_tiles")
@patch("predictions.tasks.run_is_gone", return_value=False)
@patch("predictions.tasks.get_run_status", side_effect=KeyError("404 from a proxy"))
def test_a_404_for_a_run_zenml_still_lists_leaves_the_row_running(
    _status, _gone, delete, prediction: Prediction
) -> None:
    Prediction.objects.filter(pk=prediction.pk).update(zenml_run_id="run-1", status="running")

    with pytest.raises(KeyError):
        sync_prediction_status.call(prediction_id=prediction.pk)

    prediction.refresh_from_db()
    assert prediction.status == "running"
    delete.assert_not_called()


@pytest.mark.parametrize(("listed", "gone"), [(0, True), (1, False)])
def test_run_is_gone_only_when_zenml_lists_no_run_with_that_id(listed: int, gone: bool) -> None:
    from shared.run_endpoints import run_is_gone

    with patch("zenml.client.Client") as client:
        client.return_value.list_pipeline_runs.return_value.total = listed
        assert run_is_gone("2f1c0d7e-0000-4000-8000-000000000000") is gone

    client.return_value.list_pipeline_runs.assert_called_once_with(
        id="2f1c0d7e-0000-4000-8000-000000000000", size=1, hydrate=False
    )


@pytest.mark.parametrize("zenml_says", [PipelineRunStatus.RUNNING, PipelineRunStatus.COMPLETED, PipelineRunStatus.FAILED])
@patch("predictions.tasks.latest_step_name", return_value="run_inference")
@patch("predictions.tasks.run_failure_reason", return_value="boom")
@patch("predictions.tasks.post_process_prediction")
def test_a_cancel_during_a_poll_wins_whatever_zenml_reports(
    post_process, _reason, _step, zenml_says, prediction: Prediction
) -> None:
    Prediction.objects.filter(pk=prediction.pk).update(zenml_run_id="run-1", status="running")

    def cancel_while_polling(_run_id: str) -> str:
        Prediction.objects.filter(pk=prediction.pk).update(status=PipelineRunStatus.CANCELLED)
        return zenml_says

    with patch("predictions.tasks.get_run_status", side_effect=cancel_while_polling):
        sync_prediction_status.call(prediction_id=prediction.pk)

    prediction.refresh_from_db()
    assert prediction.status == PipelineRunStatus.CANCELLED
    assert prediction.error == ""
    assert prediction.results_ready is False
    post_process.assert_not_called()


@patch("predictions.tasks.delete_input_tiles")
@patch("predictions.tasks.run_is_gone", return_value=True)
def test_a_run_that_vanishes_during_a_cancel_stays_cancelled(_gone, _delete, prediction: Prediction) -> None:
    Prediction.objects.filter(pk=prediction.pk).update(zenml_run_id="run-1", status="running")

    def cancel_then_404(_run_id: str) -> str:
        Prediction.objects.filter(pk=prediction.pk).update(status=PipelineRunStatus.CANCELLED)
        raise KeyError("No pipeline run with this ID found")

    with patch("predictions.tasks.get_run_status", side_effect=cancel_then_404):
        sync_prediction_status.call(prediction_id=prediction.pk)

    prediction.refresh_from_db()
    assert prediction.status == PipelineRunStatus.CANCELLED
    assert prediction.error == ""


@patch("predictions.tasks.delete_input_tiles")
@patch("predictions.tasks.run_is_gone", return_value=True)
@patch("predictions.tasks.get_run_status", side_effect=KeyError("No pipeline run with this ID found"))
def test_a_completed_run_awaiting_outputs_whose_run_is_gone_fails_once(
    status, _gone, delete, prediction: Prediction
) -> None:
    Prediction.objects.filter(pk=prediction.pk).update(
        zenml_run_id="run-1", status=PipelineRunStatus.COMPLETED, results_ready=False
    )

    sync_prediction_status.call(prediction_id=prediction.pk)
    sync_prediction_status.call(prediction_id=prediction.pk)

    prediction.refresh_from_db()
    assert prediction.status == PipelineRunStatus.FAILED
    assert prediction.error == "The pipeline run no longer exists in ZenML."
    assert status.call_count == 1
    delete.assert_called_once()


@patch("predictions.tasks.delete_input_tiles")
@patch("predictions.tasks.run_failure_reason", return_value="boom")
@patch("predictions.tasks.post_process_prediction")
@patch("predictions.tasks.get_run_status", return_value=PipelineRunStatus.FAILED)
def test_a_completed_run_awaiting_outputs_keeps_its_status_when_zenml_says_failed(
    _status, _post, _reason, _delete, prediction: Prediction
) -> None:
    Prediction.objects.filter(pk=prediction.pk).update(
        zenml_run_id="run-1", status=PipelineRunStatus.COMPLETED, results_ready=False
    )

    sync_prediction_status.call(prediction_id=prediction.pk)

    prediction.refresh_from_db()
    assert prediction.status == PipelineRunStatus.COMPLETED
    assert prediction.error == ""


def _awaiting_outputs(prediction: Prediction, attempts: int = 0) -> None:
    Prediction.objects.filter(pk=prediction.pk).update(
        zenml_run_id="run-1",
        status=PipelineRunStatus.COMPLETED,
        results_ready=False,
        post_run_attempts=attempts,
    )


@pytest.mark.django_db(transaction=True, available_apps=["accounts", "predictions", "django_tasks_db"])
@patch("predictions.tasks.get_run_status", return_value=PipelineRunStatus.COMPLETED)
@patch("predictions.tasks.post_process_prediction")
def test_a_poll_leaves_the_outputs_to_the_worker_already_writing_them(
    post_process, _status, prediction: Prediction
) -> None:
    _awaiting_outputs(prediction)
    other_worker = connections.create_connection("default")
    try:
        with other_worker.cursor() as cursor:
            cursor.execute("BEGIN")
            cursor.execute("SELECT id FROM predictions_prediction WHERE id = %s FOR UPDATE", [prediction.pk])
            with connection.cursor() as own:
                own.execute("SET lock_timeout = '2s'")
            sync_prediction_status.call(prediction_id=prediction.pk)
            cursor.execute("ROLLBACK")
    finally:
        other_worker.close()
        with connection.cursor() as own:
            own.execute("RESET lock_timeout")

    prediction.refresh_from_db()
    post_process.assert_not_called()
    assert prediction.results_ready is False


@pytest.mark.django_db(transaction=True, available_apps=["accounts", "predictions", "django_tasks_db"])
@patch("predictions.tasks.get_run_status", return_value=PipelineRunStatus.COMPLETED)
@patch("predictions.tasks.delete_input_tiles")
def test_writing_outputs_may_outlast_the_idle_in_transaction_timeout(
    _delete, _status, prediction: Prediction
) -> None:
    def slow_post_run(_prediction: Prediction) -> int:
        time.sleep(0.5)
        return 7

    _awaiting_outputs(prediction)
    with connection.cursor() as own:
        own.execute("SET idle_in_transaction_session_timeout = '200ms'")
    try:
        with patch("predictions.tasks.post_process_prediction", side_effect=slow_post_run):
            sync_prediction_status.call(prediction_id=prediction.pk)
    finally:
        with connection.cursor() as own:
            own.execute("RESET idle_in_transaction_session_timeout")

    prediction.refresh_from_db()
    assert prediction.results_ready is True
    assert prediction.feature_count == 7


@patch("predictions.tasks.get_run_status", return_value=PipelineRunStatus.COMPLETED)
@patch("predictions.tasks.post_process_prediction", side_effect=OSError("bucket unreachable"))
def test_a_failed_post_run_is_counted_and_retried_by_the_next_poll(
    _post, _status, prediction: Prediction
) -> None:
    _awaiting_outputs(prediction, attempts=MAX_POST_RUN_ATTEMPTS - 1)

    with pytest.raises(OSError):
        sync_prediction_status.call(prediction_id=prediction.pk)

    prediction.refresh_from_db()
    assert prediction.status == PipelineRunStatus.COMPLETED
    assert prediction.post_run_attempts == MAX_POST_RUN_ATTEMPTS
    assert DBTaskResult.objects.filter(
        task_path=sync_prediction_status.module_path, status="READY", args_kwargs__kwargs={"prediction_id": prediction.pk}
    ).exists()


@patch("predictions.tasks.delete_input_tiles")
@patch("predictions.tasks.get_run_status", return_value=PipelineRunStatus.COMPLETED)
@patch("predictions.tasks.post_process_prediction")
def test_a_post_run_that_keeps_failing_ends_the_map_request_as_failed(
    post_process, _status, delete_tiles, prediction: Prediction
) -> None:
    _awaiting_outputs(prediction, attempts=MAX_POST_RUN_ATTEMPTS)

    sync_prediction_status.call(prediction_id=prediction.pk)

    prediction.refresh_from_db()
    post_process.assert_not_called()
    assert prediction.status == PipelineRunStatus.FAILED
    assert prediction.error == f"Writing the results failed {MAX_POST_RUN_ATTEMPTS} times."
    assert prediction.is_finished
    delete_tiles.assert_called_once()


@pytest.mark.parametrize(
    ("row", "stage"),
    [
        ({"zenml_run_id": None, "status": "submitted"}, PredictionStage.QUEUED),
        ({"zenml_run_id": "run-1", "status": "running", "current_step": ""}, PredictionStage.QUEUED),
        ({"zenml_run_id": "run-1", "status": "running", "current_step": "download_input_tiles"}, PredictionStage.DOWNLOADING_IMAGERY),
        ({"zenml_run_id": "run-1", "status": "running", "current_step": "run_inference"}, PredictionStage.PREDICTING),
        ({"zenml_run_id": "run-1", "status": "completed", "results_ready": False}, PredictionStage.WRITING_RESULTS),
        ({"zenml_run_id": "run-1", "status": "completed", "results_ready": True}, None),
        ({"zenml_run_id": "run-1", "status": "failed"}, None),
    ],
)
def test_the_stage_says_where_an_unfinished_map_request_is(row: dict, stage, prediction: Prediction) -> None:
    from predictions.serializers import PredictionSerializer

    Prediction.objects.filter(pk=prediction.pk).update(**row)
    prediction.refresh_from_db()

    assert PredictionSerializer(prediction).data["stage"] == stage


@patch("predictions.tasks.latest_step_name", return_value="download_input_tiles")
@patch("predictions.tasks.get_run_status", return_value=PipelineRunStatus.RUNNING)
def test_a_poll_records_the_step_the_run_is_on(_status, latest, prediction: Prediction) -> None:
    Prediction.objects.filter(pk=prediction.pk).update(zenml_run_id="run-1", status="submitted")

    sync_prediction_status.call(prediction_id=prediction.pk)

    prediction.refresh_from_db()
    latest.assert_called_once_with("run-1")
    assert prediction.current_step == "download_input_tiles"
    assert prediction.stage == PredictionStage.DOWNLOADING_IMAGERY
