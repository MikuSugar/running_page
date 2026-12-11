import importlib
from pathlib import Path
from unittest.mock import Mock

import polyline
import pytest


@pytest.fixture
def keep_sync(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).parent / "run_page"))
    return importlib.import_module("keep_sync")


START = 1_700_000_000_000


def keep_activity(data_type, geodata=None):
    return {
        "data": {
            "id": "keep_123_log",
            "dataType": data_type,
            "startTime": START,
            "endTime": START + 60_000,
            "timezone": "Asia/Shanghai",
            "duration": 60,
            "distance": 75,
            "heartRate": {},
            "geoPoints": geodata,
        }
    }


@pytest.mark.parametrize(
    ("data_type", "activity_type", "subtype"),
    [
        ("indoorWalking", "Walk", "indoor"),
        ("stairClimbing", "StairStepper", "StairStepper"),
        ("equipmentFunctionalTraining", "Training", "equipmentFunctionalTraining"),
        ("boxing", "Training", "boxing"),
    ],
)
def test_imports_indoor_walking_and_training(
    keep_sync, data_type, activity_type, subtype
):
    data = keep_activity(data_type)
    expected_distance = 75
    if activity_type in {"StairStepper", "Training"}:
        for field in ("distance", "geoPoints", "heartRate"):
            del data["data"][field]
        expected_distance = 0
    track = keep_sync.parse_raw_data_to_nametuple(data, [], [], with_gpx=True)

    assert (track.type, track.subtype, track.distance) == (
        activity_type,
        subtype,
        expected_distance,
    )
    assert track.start_latlng is None


def test_training_history_requests_only_the_supported_workouts(keep_sync, monkeypatch):
    monkeypatch.setattr(keep_sync.time, "sleep", lambda _: None)

    def result(id_, data_type, doubtful=False):
        return {
            "stats": {
                "id": id_,
                "dataType": data_type,
                "isDoubtful": doubtful,
                "calorie": 124.5,
            }
        }

    first = [
        result("strength", "equipmentFunctionalTraining"),
        result("ignored", "equipmentFunctionalTraining", doubtful=True),
        result("stretching", "trainingStretching"),
        {"stats": None},
    ]
    second = [
        result("strength", "equipmentFunctionalTraining"),
        result("boxing", "boxing"),
    ]
    session = Mock()
    session.get.side_effect = [
        Mock(
            json=lambda: {
                "data": {"records": [{"logs": first}], "lastTimestamp": START}
            }
        ),
        Mock(
            json=lambda: {"data": {"records": [{"logs": second}], "lastTimestamp": 0}}
        ),
    ]

    assert keep_sync.get_keep_calorie_summaries(session, {}, "training") == {
        "strength": 124.5,
        "boxing": 124.5,
    }
    assert (
        session.get.call_args_list[1]
        .args[0]
        .endswith(f"type=training&lastDate={START}")
    )


def test_keep_calories_are_exported_and_survive_an_incomplete_resync(
    keep_sync, tmp_path
):
    app = keep_sync.Generator(tmp_path / "activities.db")
    workout = keep_activity("boxing")
    try:
        for reported, expected in [
            (None, None),
            (127.5, 127.5),
            (None, 127.5),
            (0, 0),
            (-1, 0),
        ]:
            workout["data"]["calorie"] = reported
            track = keep_sync.parse_raw_data_to_nametuple(workout, [], [])
            app.sync_from_app([track])
            assert app.load()[0]["calories"] == expected
    finally:
        app.session.close()
        app.session.bind.dispose()


@pytest.mark.parametrize(("point_span", "exported"), [(20_000, True), (180_000, False)])
def test_gpx_timestamp_rejection_keeps_activity_and_route(
    keep_sync, monkeypatch, point_span, exported
):
    points = [
        {"latitude": 48.01, "longitude": 2.02, "unixTimestamp": START},
        {"latitude": 48.011, "longitude": 2.02, "unixTimestamp": START + point_span},
    ]
    monkeypatch.setattr(keep_sync, "decode_runmap_data", lambda *_: points)
    download_gpx = Mock()
    monkeypatch.setattr(keep_sync, "download_keep_gpx", download_gpx)

    track = keep_sync.parse_raw_data_to_nametuple(
        keep_activity("outdoorWalking", geodata="fixture"), [], [], with_gpx=True
    )

    assert track.distance == 75
    assert len(polyline.decode(track.map.summary_polyline)) == 2
    assert download_gpx.called is exported
