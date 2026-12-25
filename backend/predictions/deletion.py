from django.db import transaction

from shared.enums import Visibility
from shared.exceptions import ResourceInUseException
from shared.integrations.stac import PREDICTIONS_COLLECTION, delete_item
from shared.storage import StoragePaths, remove_dir

from .models import Prediction


@transaction.atomic
def delete_prediction(prediction: Prediction) -> None:
    """Delete the row, then its STAC item, input chips and outputs; a failure restores the row."""
    prediction = Prediction.objects.select_for_update().get(pk=prediction.pk)
    if not prediction.is_finished:
        raise ResourceInUseException(f"Prediction {prediction.id} is still running.")
    prediction_id, stac_id = prediction.id, prediction.stac_id
    published = prediction.visibility == Visibility.PUBLIC
    prediction.delete()
    if published:
        delete_item(PREDICTIONS_COLLECTION, stac_id)
    remove_dir(StoragePaths.prediction_dir_uri(prediction_id))
