from django.conf import settings
from django.core.management.base import BaseCommand

from accounts.models import OsmUser


class Command(BaseCommand):
    help = "Make the users in FAIR_ADMIN_OSM_IDS admins, creating those not signed in yet."

    def handle(self, *args, **options) -> None:
        admin = {"is_staff": True, "is_superuser": True}
        for osm_id in settings.FAIR_ADMIN_OSM_IDS:
            user, created = OsmUser.objects.update_or_create(
                osm_id=osm_id,
                defaults=admin,
                create_defaults={**admin, "username": f"osm-{osm_id}"},
            )
            self.stdout.write(
                f"{'created' if created else 'updated'} admin {user.username} ({osm_id})"
            )
