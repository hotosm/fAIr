import re
from collections import Counter
from collections.abc import Iterable

from django.db.models import QuerySet
from rest_framework.filters import SearchFilter

from .integrations.stac import DATASETS_COLLECTION, item_ids_with_keywords

HASHTAG = re.compile(r"(?<!\S)#\w+")


def hashtags(text: str) -> list[str]:
    """The `#tags` in `text`, lower-cased, each once."""
    return list(dict.fromkeys(tag.lower() for tag in HASHTAG.findall(text)))


def count_hashtags(tags_of_each: Iterable[Iterable[str]]) -> list[dict[str, str | int]]:
    """How many entries carry each hashtag, most used first."""
    counts = Counter(tag for tags in tags_of_each for tag in set(tags) if tag.startswith("#"))
    return [{"tag": tag, "count": count} for tag, count in counts.most_common()]


def without_hashtags(text: str) -> str:
    return " ".join(HASHTAG.sub("", text).split())


class DatasetSearchFilter(SearchFilter):
    """Finds `#tags` in the STAC keywords, since a dataset's description is only in STAC."""

    def filter_queryset(self, request, queryset, view) -> QuerySet:
        if tags := hashtags(request.query_params.get(self.search_param, "")):
            queryset = queryset.filter(
                stac_id__in=item_ids_with_keywords(DATASETS_COLLECTION, tags)
            )
        return super().filter_queryset(request, queryset, view)

    def get_search_terms(self, request) -> list[str]:
        return [term for term in super().get_search_terms(request) if not HASHTAG.fullmatch(term)]
