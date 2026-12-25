from django.db.models import Q, QuerySet
from django_filters.rest_framework import BooleanFilter, FilterSet

from .enums import Visibility


class ListedFilter(FilterSet):
    listed = BooleanFilter(
        method="filter_listed",
        help_text="true leaves out other people's private rows, which admins otherwise see.",
    )

    def filter_listed(self, queryset: QuerySet, name: str, value: bool) -> QuerySet:
        user = self.request.user
        if not value or not user.is_authenticated:
            return queryset
        return queryset.filter(Q(visibility=Visibility.PUBLIC) | Q(user=user))
