import pytest
from django.core.management import call_command
from django.test import override_settings

from accounts.models import OsmUser

pytestmark = pytest.mark.django_db


@override_settings(FAIR_ADMIN_OSM_IDS=[123456])
def test_creates_a_missing_admin() -> None:
    call_command("ensure_admins")

    user = OsmUser.objects.get(osm_id=123456)
    assert (user.username, user.is_staff, user.is_superuser) == ("osm-123456", True, True)


@override_settings(FAIR_ADMIN_OSM_IDS=[42])
def test_promotes_an_existing_user_and_keeps_their_name() -> None:
    OsmUser.objects.create(osm_id=42, username="mapper")

    call_command("ensure_admins")

    user = OsmUser.objects.get(osm_id=42)
    assert (user.username, user.is_staff, user.is_superuser) == ("mapper", True, True)


@override_settings(FAIR_ADMIN_OSM_IDS=[])
def test_changes_nothing_without_ids() -> None:
    OsmUser.objects.create(osm_id=42, username="mapper")

    call_command("ensure_admins")

    assert not OsmUser.objects.filter(is_staff=True).exists()
