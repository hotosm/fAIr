from pathlib import Path

import pytest
from upath import UPath

from shared.chips import UPLOAD_WORKERS, upload_chips


@pytest.fixture
def chips(tmp_path: Path) -> dict[str, Path]:
    source = tmp_path / "local"
    source.mkdir()
    files = {f"{i}.tif": source / f"{i}.tif" for i in range(3 * UPLOAD_WORKERS)}
    for name, path in files.items():
        path.write_text(name)
    return files


def test_only_the_named_chips_are_uploaded_each_with_its_own_content(chips, tmp_path):
    target = UPath(tmp_path / "remote")
    target.mkdir()

    upload_chips(chips, set(chips) - {"0.tif"}, target)

    assert {f.name: f.read_text() for f in target.iterdir()} == {
        name: name for name in chips if name != "0.tif"
    }


def test_a_chip_that_fails_to_upload_fails_the_upload(chips, tmp_path):
    target = UPath(tmp_path / "remote")
    target.mkdir()
    chips["5.tif"].unlink()

    with pytest.raises(FileNotFoundError):
        upload_chips(chips, set(chips), target)
