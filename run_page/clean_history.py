"""One-off cleanup for historical GPS tracks.

This works entirely on the data that is already on disk: it decodes
summary_polyline from activities.json, drops points that imply an impossible
speed (using the recorded elapsed time as the sampling interval), and writes the
cleaned polyline back to activities.json and data.db.

It intentionally does not call the Keep API.
"""

import argparse
import datetime
import json
import os
import shutil
import sqlite3
import time

import polyline
from haversine import haversine

from route_processor import add_path_info
from route_review import apply_route_review, load_reviews

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DEFAULT_DB = os.path.join(ROOT, "run_page", "data.db")
DEFAULT_JSON = os.path.join(ROOT, "src", "static", "activities.json")

MAX_RUN_SPEED_MPS = 10.0
MIN_STEP_METERS = 50.0
MIN_KEPT_RATIO = 0.5


def parse_moving_time(value):
    if not value:
        return 0.0
    days = 0
    time_part = value
    if "," in value:
        day_part, time_part = value.split(", ", 1)
        days = int(day_part.split()[0])
    parts = [float(part) for part in time_part.split(":")]
    if len(parts) == 2:
        hours, minutes, seconds = 0.0, parts[0], parts[1]
    elif len(parts) == 3:
        hours, minutes, seconds = parts
    else:
        return 0.0
    return days * 86400 + hours * 3600 + minutes * 60 + seconds


def load_elapsed(db_path):
    elapsed = {}
    connection = sqlite3.connect(db_path)
    try:
        for run_id, value in connection.execute(
            "select run_id, elapsed_time from activities"
        ):
            try:
                delta = datetime.datetime.fromisoformat(value) - datetime.datetime(
                    1970, 1, 1
                )
                elapsed[int(run_id)] = delta.total_seconds()
            except Exception:
                continue
    finally:
        connection.close()
    return elapsed


def path_lengths(points):
    steps = [
        haversine(points[index], points[index + 1]) * 1000
        for index in range(len(points) - 1)
    ]
    return sum(steps), max(steps) if steps else 0.0


def remove_far_points(points, distance):
    """Drop a catastrophic fly-away that is far outside the recorded run.

    A real recording gap is at most as long as the run itself, so a point that
    is many run-lengths away from the last accepted point must be a GPS error.
    """
    if len(points) < 3:
        return points
    max_distance = max(distance * 3.0, 10000.0)
    kept = [points[0]]
    for point in points[1:]:
        if haversine(kept[-1], point) * 1000 <= max_distance:
            kept.append(point)
    return kept


def clean_points(points, elapsed_seconds, distance):
    if len(points) < 3 or elapsed_seconds <= 0:
        return points

    steps = [
        haversine(points[index], points[index + 1]) * 1000
        for index in range(len(points) - 1)
    ]
    nominal_dt = elapsed_seconds / (len(points) - 1)
    max_step = max(MIN_STEP_METERS, MAX_RUN_SPEED_MPS * nominal_dt)

    # Only drop a point when both sides of it are impossible jumps. A single
    # large step is usually a real recording gap; dropping the point after it
    # would erode the rest of the track on every re-run.
    keep = [True] * len(points)
    for index in range(1, len(points) - 1):
        if steps[index - 1] > max_step and steps[index] > max_step:
            keep[index] = False
    kept = [point for index, point in enumerate(points) if keep[index]]

    # Do not delete most of a track if the estimated sampling interval is bad.
    if len(kept) < max(2, int(MIN_KEPT_RATIO * len(points))):
        return points
    return remove_far_points(kept, distance)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument(
        "--apply",
        action="store_true",
        help="write the cleaned data (default is a dry run)",
    )
    parser.add_argument("--db", default=DEFAULT_DB)
    parser.add_argument("--json", default=DEFAULT_JSON)
    args = parser.parse_args()

    with open(args.json) as file:
        runs = json.load(file)

    elapsed_by_id = load_elapsed(args.db)
    route_reviews = load_reviews()
    changed = []

    for run in runs:
        old_polyline = run.get("summary_polyline") or ""
        if not old_polyline:
            add_path_info(run)
            continue

        points = polyline.decode(old_polyline)
        elapsed = elapsed_by_id.get(run["run_id"])
        if not elapsed:
            elapsed = parse_moving_time(run.get("moving_time"))

        kept = clean_points(points, elapsed, run["distance"])
        if len(kept) != len(points):
            before_length, before_gap = path_lengths(points)
            after_length, after_gap = path_lengths(kept)
            run["summary_polyline"] = polyline.encode(kept)
            changed.append(
                {
                    "run": run,
                    "removed": len(points) - len(kept),
                    "before_points": len(points),
                    "after_points": len(kept),
                    "before_km": before_length / 1000,
                    "after_km": after_length / 1000,
                    "before_gap": before_gap,
                    "after_gap": after_gap,
                }
            )

        # Recompute segments/abnormal for every run so the heatmap flags use
        # the same rules as the sync pipeline.
        add_path_info(run)
        apply_route_review(run, route_reviews)

    print(
        "changed %d runs, removed %d points"
        % (len(changed), sum(item["removed"] for item in changed))
    )
    print("\ntop changed runs:")
    for item in sorted(changed, key=lambda value: value["removed"], reverse=True)[:12]:
        run = item["run"]
        print(
            "  %s %s: %d -> %d points, path %.2f -> %.2f km, "
            "max gap %.0f -> %.0f m, segments %d, abnormal %s"
            % (
                run["run_id"],
                run["start_date_local"],
                item["before_points"],
                item["after_points"],
                item["before_km"],
                item["after_km"],
                item["before_gap"],
                item["after_gap"],
                len(run.get("segments") or []),
                run.get("abnormal"),
            )
        )

    watched = [9223370307171316807, 9223370263629011807, 9223370294473800807,
               9223370284968263807, 9223370285148236807, 9223370295077479807]
    print("\nwatched runs:")
    for run_id in watched:
        run = next((item for item in runs if item["run_id"] == run_id), None)
        if not run:
            continue
        changed_item = next(
            (item for item in changed if item["run"]["run_id"] == run_id), None
        )
        if changed_item:
            print(
                "  %s: %d points removed, path %.2f -> %.2f km, "
                "max gap %.0f m, segments %d, abnormal %s"
                % (
                    run_id,
                    changed_item["removed"],
                    changed_item["before_km"],
                    changed_item["after_km"],
                    changed_item["after_gap"],
                    len(run.get("segments") or []),
                    run.get("abnormal"),
                )
            )
        else:
            print(
                "  %s: unchanged, segments %d, abnormal %s"
                % (run_id, len(run.get("segments") or []), run.get("abnormal"))
            )

    if not args.apply:
        print("\ndry run only, pass --apply to write activities.json and data.db")
        return

    backup_dir = os.path.join(
        "/tmp", "running_page_clean_backup_" + time.strftime("%Y%m%d_%H%M%S")
    )
    os.makedirs(backup_dir, exist_ok=True)
    shutil.copy2(args.json, os.path.join(backup_dir, "activities.json"))
    shutil.copy2(args.db, os.path.join(backup_dir, "data.db"))

    with open(args.json, "w") as file:
        json.dump(runs, file, ensure_ascii=False)

    connection = sqlite3.connect(args.db)
    try:
        for item in changed:
            run = item["run"]
            connection.execute(
                "update activities set summary_polyline = ? where run_id = ?",
                (run["summary_polyline"], run["run_id"]),
            )
        connection.commit()
    finally:
        connection.close()

    print("\nwrote %s" % args.json)
    print("wrote %s" % args.db)
    print("backup: %s" % backup_dir)


if __name__ == "__main__":
    main()
