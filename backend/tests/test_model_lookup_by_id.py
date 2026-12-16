from rest_framework.test import APIClient

from accounts.models import OsmUser
from modelregistry.models import BaseModel, Category, LocalModel
from shared.enums import Visibility


def _ids(resp) -> list[str]:
    return [row["stac_item_id"] for row in resp.json()["results"]]


def _category(slug: str) -> Category:
    return Category.objects.get_or_create(slug=slug, defaults={"label": slug})[0]


def _base(stac_item_id: str, user: OsmUser, category: str) -> BaseModel:
    return BaseModel.objects.create(
        name=stac_item_id,
        stac_item_id=stac_item_id,
        category=_category(category),
        user=user,
        status=BaseModel.Status.ACTIVE,
        visibility=Visibility.PUBLIC,
    )


def _local(stac_item_id: str, base: BaseModel, user: OsmUser, visibility: str) -> LocalModel:
    return LocalModel.objects.create(
        name=stac_item_id,
        stac_item_id=stac_item_id,
        base_model=base,
        category=base.category,
        user=user,
        status=LocalModel.Status.ACTIVE,
        visibility=visibility,
    )


def test_base_models_filter_by_stac_item_id_across_categories(user) -> None:
    _base("bogota-tanks", user, "water-tanks")
    _base("bogota-trees", user, "trees")
    api = APIClient()
    api.force_authenticate(user=user)
    assert _ids(api.get("/api/v1/base-models/?stac_item_id=bogota-trees")) == ["bogota-trees"]


def test_local_model_lookup_by_stac_item_id_keeps_private_models_hidden(user) -> None:
    base = _base("trees-base", user, "trees")
    _local("my-trees", base, user, Visibility.PRIVATE)
    _local("public-trees", base, user, Visibility.PUBLIC)
    other = OsmUser.objects.create(osm_id=102, username="other")
    owner_api, other_api = APIClient(), APIClient()
    owner_api.force_authenticate(user=user)
    other_api.force_authenticate(user=other)
    assert _ids(owner_api.get("/api/v1/local-models/?stac_item_id=my-trees")) == ["my-trees"]
    assert _ids(other_api.get("/api/v1/local-models/?stac_item_id=my-trees")) == []


def test_anonymous_lookup_by_stac_item_id_finds_public_models(user) -> None:
    base = _base("trees-base", user, "trees")
    _base("bogota-tanks", user, "water-tanks")
    _local("public-trees", base, user, Visibility.PUBLIC)
    _local("my-trees", base, user, Visibility.PRIVATE)
    api = APIClient()
    assert _ids(api.get("/api/v1/base-models/?stac_item_id=bogota-tanks")) == ["bogota-tanks"]
    assert _ids(api.get("/api/v1/local-models/?stac_item_id=public-trees")) == ["public-trees"]
    assert _ids(api.get("/api/v1/local-models/?stac_item_id=my-trees")) == []
