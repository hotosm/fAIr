from unittest.mock import patch

from django.conf import settings

from shared.integrations.stac import _public_links

_LINKS = [
    {"rel": "collection", "href": "http://stac:8080/collections/base-models"},
    {"rel": "root", "href": "http://stac:8080/"},
    {"rel": "license", "href": "https://spdx.org/licenses/MIT.html"},
    {"rel": "cite-as", "href": "https://doi.org/10.0/x"},
]


def test_drops_internal_host_links_without_a_public_stac_url() -> None:
    with (
        patch.object(settings, "FAIR_STAC_API_URL", "http://stac:8080"),
        patch.object(settings, "FAIR_STAC_PUBLIC_URL", None),
    ):
        out = _public_links(_LINKS)
    assert {link["rel"] for link in out} == {"license", "cite-as"}


def test_points_internal_host_links_at_the_public_stac_url() -> None:
    dataset = {
        "rel": "derived_from",
        "href": "http://stac:8080/collections/datasets/items/freetown-trees",
        "type": "application/geo+json",
    }
    with (
        patch.object(settings, "FAIR_STAC_API_URL", "http://stac:8080"),
        patch.object(settings, "FAIR_STAC_PUBLIC_URL", "https://stac.ai.hotosm.org/stac"),
    ):
        out = _public_links([dataset, _LINKS[2]])
    assert out == [
        {
            "rel": "derived_from",
            "href": "https://stac.ai.hotosm.org/stac/collections/datasets/items/freetown-trees",
            "type": "application/geo+json",
        },
        _LINKS[2],
    ]
