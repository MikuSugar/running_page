#!/usr/bin/env python3
"""Backfill missing activity locations from route coordinates (offline).

Only activities without ``location_country`` and with a ``summary_polyline`` are
considered. A province is assigned only when the route's first point, median
point, centroid, and sampled majority all agree on the same Chinese province.
"""

import argparse
import json
import statistics
import sqlite3
from collections import Counter
from pathlib import Path
from tempfile import NamedTemporaryFile

import polyline
from config import JSON_FILE, SQL_FILE

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_GEOJSON = ROOT / "src" / "assets" / "china-provinces.json"
SAMPLE_POINTS = 40


def load_provinces(geojson_path):
    with open(geojson_path, encoding="utf-8") as file:
        data = json.load(file)

    provinces = []
    for feature in data.get("features", []):
        name = (feature.get("properties") or {}).get("name")
        geometry = feature.get("geometry") or {}
        coordinates = geometry.get("coordinates") or []
        if not name or not coordinates:
            continue
        polygons = (
            [coordinates]
            if geometry.get("type") == "Polygon"
            else coordinates
        )
        parsed = []
        min_lng = min_lat = float("inf")
        max_lng = max_lat = float("-inf")
        for polygon in polygons:
            if not polygon:
                continue
            outer = [(point[0], point[1]) for point in polygon[0]]
            holes = [
                [(point[0], point[1]) for point in ring]
                for ring in polygon[1:]
            ]
            parsed.append((outer, holes))
            for lng, lat in outer:
                min_lng = min(min_lng, lng)
                max_lng = max(max_lng, lng)
                min_lat = min(min_lat, lat)
                max_lat = max(max_lat, lat)
        if parsed:
            provinces.append(
                (name, (min_lng, min_lat, max_lng, max_lat), parsed)
            )
    return provinces


def point_in_ring(lng, lat, ring):
    inside = False
    previous_lng, previous_lat = ring[-1]
    for current_lng, current_lat in ring:
        if (previous_lat > lat) != (current_lat > lat):
            cross_lng = (
                (current_lng - previous_lng)
                * (lat - previous_lat)
                / (current_lat - previous_lat)
                + previous_lng
            )
            if lng < cross_lng:
                inside = not inside
        previous_lng, previous_lat = current_lng, current_lat
    return inside


def province_at(lat, lng, provinces):
    if not (-90 <= lat <= 90 and -180 <= lng <= 180):
        return None
    for name, bounds, polygons in provinces:
        min_lng, min_lat, max_lng, max_lat = bounds
        if not (min_lng <= lng <= max_lng and min_lat <= lat <= max_lat):
            continue
        for outer, holes in polygons:
            if point_in_ring(lng, lat, outer) and not any(
                point_in_ring(lng, lat, hole) for hole in holes
            ):
                return name
    return None


def province_for_route(encoded, provinces):
    try:
        points = polyline.decode(encoded)
    except Exception:
        return None, "invalid_polyline"
    if not points:
        return None, "empty_polyline"

    lats = [lat for lat, _ in points]
    lngs = [lng for _, lng in points]

    first = province_at(lats[0], lngs[0], provinces)
    median_province = province_at(
        statistics.median(lats), statistics.median(lngs), provinces
    )
    centroid_province = province_at(
        sum(lats) / len(lats), sum(lngs) / len(lngs), provinces
    )

    step = max(1, len(points) // SAMPLE_POINTS)
    sample = points[::step][:SAMPLE_POINTS]
    counts = Counter(
        province
        for lat, lng in sample
        if (province := province_at(lat, lng, provinces)) is not None
    )
    majority = counts.most_common(1)[0][0] if counts else None

    results = {first, median_province, centroid_province, majority}
    if None in results:
        if not any(results):
            return None, "outside_china"
        return None, "ambiguous"
    if len(results) > 1:
        return None, "ambiguous"
    return results.pop(), None


def location_for_province(province):
    return str({"country": "中国", "province": province})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--apply",
        action="store_true",
        help="write changes to data.db and activities.json (default: dry run)",
    )
    parser.add_argument(
        "--json", default=JSON_FILE, help="Path to activities.json"
    )
    parser.add_argument(
        "--db", default=SQL_FILE, help="Path to data.db"
    )
    parser.add_argument(
        "--geojson",
        default=str(DEFAULT_GEOJSON),
        help="Path to china-provinces.json",
    )
    args = parser.parse_args()

    json_path = Path(args.json)
    db_path = Path(args.db)
    with json_path.open(encoding="utf-8") as file:
        activities = json.load(file)
    provinces = load_provinces(args.geojson)

    connection = sqlite3.connect(db_path)
    try:
        db_locations = dict(
            connection.execute(
                "select run_id, location_country from activities"
            )
        )
        updates = []
        by_province = Counter()
        by_province_type = Counter()
        skipped = Counter()
        skipped_examples = []

        candidates = [
            activity
            for activity in activities
            if not activity.get("location_country")
            and activity.get("summary_polyline")
        ]
        for activity in candidates:
            run_id = activity["run_id"]
            if run_id not in db_locations:
                skipped["missing_in_db"] += 1
                continue
            if db_locations[run_id]:
                skipped["already_in_db"] += 1
                continue
            province, reason = province_for_route(
                activity["summary_polyline"], provinces
            )
            if province is None:
                skipped[reason] += 1
                if len(skipped_examples) < 20:
                    skipped_examples.append(
                        (
                            activity.get("start_date_local"),
                            activity.get("type"),
                            run_id,
                            reason,
                        )
                    )
                continue
            activity["location_country"] = location_for_province(province)
            updates.append((activity["location_country"], run_id))
            by_province[province] += 1
            by_province_type[(province, activity.get("type"))] += 1

        without_route = sum(
            1
            for activity in activities
            if not activity.get("location_country")
            and not activity.get("summary_polyline")
        )
        print(f"Activities: {len(activities)}")
        print(
            f"Missing location with route: {len(candidates)} "
            f"(without route: {without_route})"
        )
        print(f"Fillable: {len(updates)}")
        for province, count in by_province.most_common():
            types = ", ".join(
                f"{activity_type} {type_count}"
                for (prov, activity_type), type_count
                in sorted(by_province_type.items())
                if prov == province
            )
            print(f"  {province}: {count} ({types})")
        if skipped:
            print(
                "Skipped: "
                + ", ".join(
                    f"{reason} {count}" for reason, count in skipped.items()
                )
            )
            for example in skipped_examples:
                print(f"  skip {example}")

        if not args.apply:
            print("Dry run only; pass --apply to update data.db and activities.json")
            return
        if not updates:
            print("No location updates needed")
            return

        temp_path = None
        try:
            with NamedTemporaryFile(
                "w", encoding="utf-8", dir=json_path.parent, delete=False
            ) as file:
                temp_path = Path(file.name)
                json.dump(activities, file)
            with connection:
                before = connection.total_changes
                connection.executemany(
                    "update activities set location_country = ? "
                    "where run_id = ? "
                    "and (location_country is null or location_country = '')",
                    updates,
                )
                changed = connection.total_changes - before
                if changed != len(updates):
                    raise RuntimeError(
                        f"Expected {len(updates)} database updates, "
                        f"got {changed}"
                    )
            temp_path.replace(json_path)
            temp_path = None
        finally:
            if temp_path is not None:
                temp_path.unlink(missing_ok=True)
        print(f"Updated {len(updates)} activities")
    finally:
        connection.close()


if __name__ == "__main__":
    main()
