from datetime import UTC, datetime
from types import SimpleNamespace
from unittest.mock import MagicMock, create_autospec, patch

import pystac
import yaml
from fair.client import FairClient
from fair.stac.constants import OCI_IMAGE_INDEX_TYPE
from fair.zenml.config import generate_inference_config

from predictions.pipeline import DOWNLOAD_STEP, submit_map_request

_MODEL_IMAGE = "ghcr.io/hotosm/fair-models/buildings@sha256:abc"
_BACKEND_IMAGE = "ghcr.io/hotosm/fair/api:3.7.0"
_PREFIXES = {"image": "s3://fair-data/predictions/7/input/image"}


def _model_item() -> pystac.Item:
    item = pystac.Item("buildings", None, None, datetime.now(UTC), {})
    item.properties["mlm:input"] = [{"name": "image"}]
    item.add_asset("model", pystac.Asset("s3://fair-data/models/buildings/model.onnx"))
    item.add_asset("mlm:training", pystac.Asset(_MODEL_IMAGE, media_type=OCI_IMAGE_INDEX_TYPE))
    return item


def _submit(tmp_path, pipeline: MagicMock) -> str:
    config_path = tmp_path / "inference.yaml"
    config_path.write_text(yaml.dump(generate_inference_config(_model_item(), _PREFIXES)))
    client = create_autospec(FairClient, instance=True)
    client._prepare_inference_pipeline.return_value = (
        SimpleNamespace(__name__="models.buildings.pipeline"),
        config_path,
    )
    pipeline.with_options.return_value.return_value.id = "run-9"
    with patch("predictions.pipeline.predict_with_download", pipeline):
        return submit_map_request(
            client,
            model_id="buildings",
            imagery={"image": "https://tiles.example/{z}/{x}/{y}"},
            zoom=19,
            tile_size=None,
            geometry={"type": "Point", "coordinates": [0, 0]},
            params={},
            prefixes=_PREFIXES,
            backend_image=_BACKEND_IMAGE,
        )


def test_the_download_step_runs_in_the_backend_image_and_inference_in_the_model_image(
    tmp_path,
) -> None:
    pipeline = MagicMock()

    assert _submit(tmp_path, pipeline) == "run-9"

    config = yaml.safe_load((tmp_path / "inference.yaml").read_text())
    assert config["steps"][DOWNLOAD_STEP]["settings"]["docker"] == {
        "parent_image": _BACKEND_IMAGE,
        "skip_build": True,
    }
    assert config["settings"]["docker"]["parent_image"] == _MODEL_IMAGE
    assert "parameters" not in config


def test_the_model_step_gets_its_own_parameters_and_the_downloaded_chips_in_their_place(
    tmp_path,
) -> None:
    pipeline = MagicMock()

    _submit(tmp_path, pipeline)

    run_args = pipeline.with_options.return_value.call_args.kwargs
    assert run_args["step_module"] == "models.buildings.pipeline"
    assert run_args["run_params"]["model_uri"] == "s3://fair-data/models/buildings/model.onnx"
    assert "input_images" not in run_args["run_params"]
    assert run_args["prefixes"] == _PREFIXES
