import importlib
from pathlib import Path

import polyline
import pytest


@pytest.fixture
def route_modules(monkeypatch):
    monkeypatch.syspath_prepend(str(Path(__file__).parent / "run_page"))
    return importlib.import_module("route_review"), importlib.import_module("bark_notify")


def test_only_matching_manual_review_can_clear_rule_flag(route_modules):
    review, _ = route_modules
    hike = {
        "run_id": 42,
        "type": "Hiking",
        "summary_polyline": polyline.encode([(30, 120), (30.001, 120), (30.002, 120)]),
        "segments": [[0, 2]],
        "abnormal": True,
    }
    reviews = {}
    review.save_verdict(hike, reviews, False)
    assert review.apply_route_review(hike.copy(), reviews)["abnormal"] is True

    reviews["42"]["source"] = "manual"
    assert review.apply_route_review(hike.copy(), reviews)["abnormal"] is False
    for change in ({"segments": [[0, 1]]}, {"type": "Walk"}, {"run_id": 43}):
        assert review.apply_route_review({**hike, **change}, reviews)["abnormal"] is True


def test_review_and_report_all_drawable_sports(route_modules, tmp_path, monkeypatch):
    review, bark = route_modules
    activities_file = tmp_path / "activities.json"
    reviews_file = tmp_path / "route_reviews.json"
    monkeypatch.setattr(review, "JSON_FILE", activities_file)
    monkeypatch.setattr(review, "REVIEWS_FILE", reviews_file)
    monkeypatch.setenv("OC_GO_AI_GITHUB_KEY", "test-key")
    monkeypatch.setenv("MAPBOX_STATIC_TOKEN", "test-token")

    def activity(run_id, sport, **fields):
        return {
            "run_id": run_id,
            "type": sport,
            "summary_polyline": polyline.encode([(30.0, 120.0), (30.001, 120.0)]),
            "segments": [[0, 1]],
            "abnormal": False,
            **fields,
        }

    cached_run = activity(1, "Run")
    ride = activity(2, "Ride")
    walk = activity(3, "Walk")
    hike = activity(4, "Hiking")
    kayak = activity(5, "Kayaking")
    rule_flagged = activity(6, "Ride", abnormal=True)
    no_route = activity(7, "Walk", segments=[])
    treadmill = activity(8, "Run", subtype="treadmill")
    review.write_json(
        activities_file,
        [cached_run, ride, walk, hike, kayak, rule_flagged, no_route, treadmill],
    )
    review.write_json(
        reviews_file,
        {"1": {"route": review.route_fingerprint(cached_run), "abnormal": False}},
    )

    def fake_judge(image, api_key, activity_type):
        judged.append((image, activity_type))
        return activity_type == "Ride"

    judged = []
    monkeypatch.setattr(review, "render_route", lambda item, token: item["run_id"])
    monkeypatch.setattr(review, "judge_image", fake_judge)
    assert bark.route_status(walk, review.load_reviews()) == "尚未完成 AI 复核（算法未判异常）"

    assert review.review_pending() == {"pending": 0, "issues": {}}
    assert set(judged) == {(2, "Ride"), (3, "Walk"), (4, "Hiking"), (5, "Kayaking")}
    exported = {item["run_id"]: item for item in review.read_json(activities_file)}
    assert {run_id for run_id, item in exported.items() if item["abnormal"]} == {2, 6}
    reviews = review.load_reviews()
    assert review.apply_route_review(ride.copy(), reviews)["abnormal"] is True
    assert review.route_verdict({**ride, "type": "Kayaking"}, reviews) is None
    assert bark.route_status(exported[2], reviews) == "异常"
    assert bark.route_status(exported[3], reviews) == "未发现异常"
    assert bark.route_status(no_route, reviews) == "无可绘制轨迹"
    assert bark.route_status(treadmill, reviews) == "不适用（跑步机）"

    judged.clear()
    assert review.review_pending() == {"pending": 0, "issues": {}}
    assert judged == []
