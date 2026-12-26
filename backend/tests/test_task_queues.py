import pytest

from datasets.tasks import build_dataset, publish_dataset_to_hf
from modelregistry.tasks import register_base_model
from predictions.tasks import submit_prediction
from trainings.tasks import submit_training
from validation.tasks import build_project


@pytest.mark.parametrize(
    ("task", "queue"),
    [
        (build_dataset, "datasets"),
        (publish_dataset_to_hf, "datasets"),
        (register_base_model, "default"),
        (submit_prediction, "default"),
        (submit_training, "default"),
        (build_project, "default"),
    ],
)
def test_only_long_dataset_work_uses_the_dataset_queue(task, queue):
    assert task.queue_name == queue
