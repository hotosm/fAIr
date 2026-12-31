from rest_framework.throttling import UserRateThrottle


class FileRateThrottle(UserRateThrottle):
    """Files have their own rate: QGIS and GDAL fetch the links many times while a map is open."""

    scope = "files"
