"""QGIS layer definition (.qlr) files that open a vector file over its XYZ imagery."""

import uuid
import xml.etree.ElementTree as ET
from collections.abc import Mapping
from urllib.parse import quote

from django.http import HttpResponse

OUTLINE_COLOR = "214,63,64,255"
FILL_COLOR = "214,63,64,60"
MAX_IMAGERY_ZOOM = 22
# (QGIS's own srsid, EPSG code): QGIS 3.44 treats a layer as having no CRS without the srsid.
GEOJSON_CRS = ("3452", "EPSG:4326")
XYZ_CRS = ("3857", "EPSG:3857")

_SYMBOLS = {
    "point": (
        "marker",
        "SimpleMarker",
        {"name": "circle", "color": FILL_COLOR, "outline_color": OUTLINE_COLOR, "size": "3"},
    ),
    "line": ("line", "SimpleLine", {"line_color": OUTLINE_COLOR, "line_width": "0.6"}),
    "polygon": (
        "fill",
        "SimpleFill",
        {"color": FILL_COLOR, "outline_color": OUTLINE_COLOR, "outline_width": "0.5"},
    ),
}


def layer_definition(
    title: str, vector_name: str, vector_url: str, imagery: Mapping[str, str], geometry_type: str
) -> bytes:
    """A .qlr group holding the vector layer on top of one XYZ layer per imagery entry."""
    root = ET.Element("qlr")
    tree = ET.SubElement(root, "layer-tree-group", name="")
    group = ET.SubElement(tree, "layer-tree-group", name=title, expanded="1", checked="Qt::Checked")
    layers = ET.SubElement(root, "maplayers")

    vector = _add_layer(
        group, layers, "vector", vector_name, "ogr", f"/vsicurl/{vector_url}", GEOJSON_CRS
    )
    symbol_type, symbol_class, options = _SYMBOLS[geometry_type]
    renderer = ET.SubElement(vector, "renderer-v2", type="singleSymbol", symbollevels="0")
    symbols = ET.SubElement(renderer, "symbols")
    symbol = ET.SubElement(symbols, "symbol", type=symbol_type, name="0", alpha="1")
    layer = ET.SubElement(symbol, "layer", {"class": symbol_class, "enabled": "1"})
    option_map = ET.SubElement(layer, "Option", type="Map")
    for name, value in options.items():
        ET.SubElement(option_map, "Option", name=name, value=value, type="QString")

    for name, url in imagery.items():
        label = "Imagery" if len(imagery) == 1 else f"Imagery, {name}"
        source = f"type=xyz&zmin=0&zmax={MAX_IMAGERY_ZOOM}&url={quote(url, safe=':/{}')}"
        _add_layer(group, layers, "raster", label, "wms", source, XYZ_CRS)
    return b"<!DOCTYPE qgis-layer-definition>\n" + ET.tostring(root, encoding="utf-8")


def _add_layer(
    group: ET.Element,
    layers: ET.Element,
    layer_type: str,
    name: str,
    provider: str,
    source: str,
    crs: tuple[str, str],
) -> ET.Element:
    layer_id = f"fair_{uuid.uuid4().hex}"
    ET.SubElement(
        group,
        "layer-tree-layer",
        id=layer_id,
        name=name,
        providerKey=provider,
        source=source,
        checked="Qt::Checked",
        expanded="0",
    )
    layer = ET.SubElement(layers, "maplayer", type=layer_type)
    ET.SubElement(layer, "id").text = layer_id
    ET.SubElement(layer, "datasource").text = source
    ET.SubElement(layer, "layername").text = name
    ET.SubElement(layer, "provider").text = provider
    reference = ET.SubElement(ET.SubElement(layer, "srs"), "spatialrefsys")
    for tag, value in zip(("srsid", "authid"), crs, strict=True):
        ET.SubElement(reference, tag).text = value
    return layer


def qlr_response(filename: str, content: bytes) -> HttpResponse:
    return HttpResponse(
        content,
        content_type="application/x-qgis-layer-definition",
        headers={"Content-Disposition": f'attachment; filename="{filename}.qlr"'},
    )
