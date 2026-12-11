import argparse
import base64
import json
import os
import time
import traceback
import xml.etree.ElementTree as ET
import zlib
from collections import namedtuple
from datetime import UTC, datetime, timedelta
from xml.dom import minidom

import eviltransform
import gpxpy
import polyline
import requests
from config import (
    GPX_FOLDER,
    JSON_FILE,
    SQL_FILE,
    TCX_FOLDER,
    run_map,
    start_point,
)
from Crypto.Cipher import AES
from haversine import haversine
from generator import Generator
from generator.db import normalize_calories

from utils import adjust_time

KEEP_SPORT_TYPES = ["running", "hiking", "cycling", "training"]
KEEP_TRAINING_TYPES = {"equipmentFunctionalTraining", "boxing"}
KEEP2STRAVA = {
    "outdoorWalking": "Walk",
    "indoorWalking": "Walk",
    "outdoorRunning": "Run",
    "outdoorCycling": "Ride",
    "indoorCycling": "Ride",
    "indoorRunning": "Run",
    "mountaineering": "Hiking",
    "stairClimbing": "StairStepper",
}
KEEP_INDOOR_SUBTYPES = {
    "indoorRunning": "treadmill",
    "indoorWalking": "indoor",
    "indoorCycling": "indoor",
}
KEEP2TCX = {
    "outdoorWalking": "Walking",
    "outdoorRunning": "Running",
    "outdoorCycling": "Biking",
    "indoorRunning": "Running",
    "mountaineering": "Hiking",
}

# need to test
LOGIN_API = "https://api.gotokeep.com/v1.1/users/login"
RUN_DATA_API = "https://api.gotokeep.com/pd/v3/stats/detail?dateUnit=all&type={sport_type}&lastDate={last_date}"
RUN_LOG_API = "https://api.gotokeep.com/pd/v3/{sport_type}log/{run_id}"

HR_FRAME_THRESHOLD_IN_DECISECOND = 100  # Maximum time difference to consider a data point as the nearest, the unit is decisecond(分秒)

TIMESTAMP_THRESHOLD_IN_DECISECOND = 3_600_000  # Threshold for target timestamp adjustment, the unit of timestamp is decisecond(分秒), so the 3_600_000 stands for 100 hours sports time. 100h = 100 * 60 * 60 * 10

# If your points need trans from gcj02 to wgs84 coordinate which use by Mapbox
TRANS_GCJ02_TO_WGS84 = True

# A running pace faster than 36 km/h means the point is a GPS glitch, not a run.
MAX_RUN_SPEED_MPS = 10.0

# Keep's unixTimestamp unit is inconsistent: seconds, deciseconds or milliseconds.
# raw timestamp units per second, used to infer the unit of a record.
GPS_TIMESTAMP_SCALES = (1, 10, 1000)


def login(session, mobile, password):
    headers = {
        "User-Agent": "Mozilla/5.0 (X11; Ubuntu; Linux x86_64; rv:78.0) Gecko/20100101 Firefox/78.0",
        "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
    }
    data = {"mobile": mobile, "password": password}
    r = session.post(LOGIN_API, headers=headers, data=data)
    if r.ok:
        token = r.json()["data"]["token"]
        headers["Authorization"] = f"Bearer {token}"
        return session, headers


def iter_keep_activity_stats(session, headers, sport_type):
    last_date = 0

    while True:
        r = session.get(
            RUN_DATA_API.format(sport_type=sport_type, last_date=last_date),
            headers=headers,
            timeout=20,
        )
        r.raise_for_status()
        page = r.json()["data"]
        for record in page["records"]:
            for log in record["logs"]:
                stats = log.get("stats")
                if not stats or stats.get("isDoubtful"):
                    continue
                yield stats
        next_date = page["lastTimestamp"]
        if not next_date:
            return
        if next_date == last_date:
            raise ValueError(f"Keep {sport_type} history returned the same page twice")
        last_date = next_date
        since_time = datetime.fromtimestamp(last_date // 1000, tz=UTC)
        print(f"Reading Keep {sport_type} history before {since_time}")
        time.sleep(1)


def get_keep_calorie_summaries(session, headers, sport_type):
    return {
        stats["id"]: normalize_calories(stats.get("calorie"))
        for stats in iter_keep_activity_stats(session, headers, sport_type)
        if sport_type != "training" or stats.get("dataType") in KEEP_TRAINING_TYPES
    }


def get_single_run_data(session, headers, run_id, sport_type):
    r = session.get(
        RUN_LOG_API.format(sport_type=sport_type, run_id=run_id),
        headers=headers,
        timeout=20,
    )
    if r.ok:
        return r.json()


def decode_runmap_data(text, is_geo=False):
    _bytes = base64.b64decode(text)
    key = "NTZmZTU5OzgyZzpkODczYw=="
    iv = "MjM0Njg5MjQzMjkyMDMwMA=="
    if is_geo:
        cipher = AES.new(base64.b64decode(key), AES.MODE_CBC, base64.b64decode(iv))
        _bytes = cipher.decrypt(_bytes)
    run_points_data = zlib.decompress(_bytes, 16 + zlib.MAX_WBITS)
    run_points_data = json.loads(run_points_data)
    return run_points_data


def infer_timestamp_scale(points, expected_duration):
    """Return raw timestamp units per second, or None if they are unusable.

    Keep's unixTimestamp unit differs between records (seconds, deciseconds or
    milliseconds). Compare the timestamp span with the recorded duration and
    pick the unit that matches; when none fits, the timestamps cannot be
    trusted for speed checks.
    """
    if len(points) < 2 or expected_duration <= 0:
        return None
    raw = [point.get("timestamp") or 0 for point in points]
    # missing timestamps become 0 in parse_raw_data_to_nametuple, so only accept
    # a monotonic timeline (a relative timeline may legitimately start at 0)
    if any(previous > current for previous, current in zip(raw, raw[1:])):
        return None
    span = raw[-1] - raw[0]
    if span <= 0:
        return None

    best = None
    for scale in GPS_TIMESTAMP_SCALES:
        span_seconds = span / scale
        error = abs(span_seconds - expected_duration)
        if best is None or error < best[0]:
            best = (error, scale, span_seconds)

    _, scale, span_seconds = best
    if not 0.5 * expected_duration <= span_seconds <= 1.5 * expected_duration:
        return None
    return scale


def gps_outlier_indices(points, expected_duration, max_speed=MAX_RUN_SPEED_MPS):
    """Return indices of points that imply a speed above max_speed.

    Each point is compared with the last accepted point, so a burst of bad
    points (GPS re-acquisition, location jumps) is dropped as a whole. A real
    recording gap stays: its time delta is large enough for the implied speed
    to remain plausible.
    """
    if len(points) < 3:
        return []
    scale = infer_timestamp_scale(points, expected_duration)
    if scale is None:
        return []

    kept = [0]
    for index in range(1, len(points)):
        anchor = points[kept[-1]]
        point = points[index]
        delta_seconds = (point["timestamp"] - anchor["timestamp"]) / scale
        if delta_seconds <= 0:
            continue
        distance_m = (
            haversine(
                (anchor["latitude"], anchor["longitude"]),
                (point["latitude"], point["longitude"]),
            )
            * 1000
        )
        if distance_m / delta_seconds > max_speed:
            continue
        kept.append(index)

    kept_set = set(kept)
    # If the anchor itself is a bad first fix, everything can get rejected.
    # Skip the filter rather than deleting most of an otherwise usable track.
    if len(kept) < max(2, int(0.5 * len(points))):
        return []
    return [index for index in range(len(points)) if index not in kept_set]


def parse_raw_data_to_nametuple(
    run_data, old_gpx_ids, old_tcx_ids, with_gpx=False, with_tcx=False
):
    run_data = run_data["data"]
    data_type = run_data["dataType"]
    activity_type = KEEP2STRAVA.get(data_type, "Training")
    route_points = []

    # 5898009e387e28303988f3b7_9223370441312156007_rn middle
    keep_id = run_data["id"].split("_")[1]

    start_time = run_data["startTime"]
    avg_heart_rate = None
    elevation_gain = None
    decoded_hr_data = []
    if heart_rate := run_data.get("heartRate"):
        avg_heart_rate = heart_rate.get("averageHeartRate")
        heart_rate_data = heart_rate.get("heartRates")
        if heart_rate_data:
            decoded_hr_data = decode_runmap_data(heart_rate_data)
        # fix #66
        if avg_heart_rate and avg_heart_rate < 0:
            avg_heart_rate = None

    if geo_points := run_data.get("geoPoints"):
        route_points = decode_runmap_data(geo_points, True)
        for point in route_points:
            if TRANS_GCJ02_TO_WGS84:
                point["latitude"], point["longitude"] = eviltransform.gcj2wgs(
                    point["latitude"], point["longitude"]
                )
            stamp = point.get("timestamp")
            if stamp is None:
                stamp = point.get("unixTimestamp") or 0
            point["timestamp"] = int(stamp)
            hr = find_nearest_hr(decoded_hr_data, point["timestamp"], start_time)
            if hr:
                point["hr"] = hr

        expected_duration = (run_data["endTime"] - start_time) / 1000
        dropped = gps_outlier_indices(route_points, expected_duration)
        if dropped:
            print(f"filtered {len(dropped)} GPS outlier points for keep id {keep_id}")
            dropped_set = set(dropped)
            route_points = [
                point
                for index, point in enumerate(route_points)
                if index not in dropped_set
            ]

        if data_type in KEEP2TCX and data_type != "indoorRunning":
            if with_gpx:
                try:
                    gpx_data = parse_points_to_gpx(
                        run_data, route_points, activity_type
                    )
                except KeepGPXTimestampError as error:
                    # The workout totals and geometry are still usable on the site.
                    print(f"::warning::Skipping GPX export: {error}")
                else:
                    elevation_gain = gpx_data.get_uphill_downhill().uphill
                    if str(keep_id) not in old_gpx_ids:
                        download_keep_gpx(gpx_data.to_xml(), str(keep_id))
            if with_tcx:
                tcx_data = parse_points_to_tcx(
                    run_data, route_points, KEEP2TCX[data_type]
                )
                # elevation_gain = tcx_data.get_uphill_downhill().uphill
                if str(keep_id) not in old_tcx_ids:
                    download_keep_tcx(tcx_data.toprettyxml(), str(keep_id))
    else:
        print(f"ID {keep_id} no gps data")
    coordinates = [(point["latitude"], point["longitude"]) for point in route_points]
    polyline_str = polyline.encode(coordinates) if coordinates else ""
    start_latlng = start_point(*coordinates[0]) if coordinates else None
    start_date = datetime.fromtimestamp(start_time // 1000, tz=UTC)
    tz_name = run_data.get("timezone", "")
    start_date_local = adjust_time(start_date, tz_name)
    end = datetime.fromtimestamp(run_data["endTime"] // 1000, tz=UTC)
    end_local = adjust_time(end, tz_name)
    if not run_data["duration"]:
        print(f"ID {keep_id} has no total time just ignore please check")
        return
    distance = (
        (run_data.get("distance") or 0)
        if activity_type in {"StairStepper", "Training"}
        else run_data["distance"]
    )
    d = {
        "id": int(keep_id),
        "name": f"{activity_type} from keep",
        "type": activity_type,
        "subtype": KEEP_INDOOR_SUBTYPES.get(
            data_type, data_type if activity_type == "Training" else activity_type
        ),
        "start_date": datetime.strftime(start_date, "%Y-%m-%d %H:%M:%S"),
        "end": datetime.strftime(end, "%Y-%m-%d %H:%M:%S"),
        "start_date_local": datetime.strftime(start_date_local, "%Y-%m-%d %H:%M:%S"),
        "end_local": datetime.strftime(end_local, "%Y-%m-%d %H:%M:%S"),
        "length": distance,
        "average_heartrate": int(avg_heart_rate) if avg_heart_rate else None,
        "map": run_map(polyline_str),
        "start_latlng": start_latlng,
        "distance": distance,
        "calories": normalize_calories(run_data.get("calorie")),
        "moving_time": timedelta(seconds=run_data["duration"]),
        "elapsed_time": timedelta(
            seconds=int((run_data["endTime"] - run_data["startTime"]) // 1000)
        ),
        "average_speed": distance / run_data["duration"],
        "elevation_gain": elevation_gain,
        "location_country": str(run_data.get("region", "")),
    }
    return namedtuple("x", d.keys())(*d.values())


def get_all_keep_tracks(
    email,
    password,
    old_tracks_ids,
    keep_sports_data_api,
    with_gpx=False,
    with_tcx=False,
    full_sync=False,
):
    if with_gpx and not os.path.exists(GPX_FOLDER):
        os.mkdir(GPX_FOLDER)
    if with_tcx and not os.path.exists(TCX_FOLDER):
        os.mkdir(TCX_FOLDER)
    s = requests.Session()
    s, headers = login(s, email, password)
    tracks = []
    for api in keep_sports_data_api:
        calorie_summaries = get_keep_calorie_summaries(s, headers, api)
        runs = list(calorie_summaries)
        if not full_sync:
            runs = [run for run in runs if run.split("_")[1] not in old_tracks_ids]
        print(f"{len(runs)} new keep {api} data to generate")
        old_gpx_ids = []
        if with_gpx and not full_sync:
            old_gpx_ids = os.listdir(GPX_FOLDER)
            old_gpx_ids = [
                i.split(".")[0] for i in old_gpx_ids if not i.startswith(".")
            ]
        old_tcx_ids = []
        if with_tcx and not full_sync:
            old_tcx_ids = os.listdir(TCX_FOLDER)
            old_tcx_ids = [
                i.split(".")[0] for i in old_tcx_ids if not i.startswith(".")
            ]
        for run in runs:
            print(f"parsing keep id {run}")
            try:
                run_data = get_single_run_data(s, headers, run, api)
                track = parse_raw_data_to_nametuple(
                    run_data, old_gpx_ids, old_tcx_ids, with_gpx, with_tcx
                )
                if track is not None:
                    if track.calories is None:
                        track = track._replace(calories=calorie_summaries[run])
                    tracks.append(track)
            except Exception as e:  # noqa: BLE001
                print(f"Something wrong paring keep id {run}: " + str(e))
                traceback.print_exc()
    return tracks


class KeepGPXTimestampError(ValueError):
    """A track point has no unambiguous timestamp within the activity."""


def parse_points_to_gpx(run_data, run_points_data, sport_type):
    """Convert Keep track points to GPX with validated UTC timestamps."""
    start_ms = int(run_data["startTime"])
    end_ms = int(run_data["endTime"])
    activity_id = run_data.get("id", "<unknown>")
    if end_ms < start_ms:
        raise ValueError(f"Keep activity {activity_id}: endTime precedes startTime")

    # Allow one second for rounding at the activity boundaries.
    lower_ms = start_ms - 1000
    upper_ms = end_ms + 1000
    previous_ms = lower_ms

    gpx = gpxpy.gpx.GPX()
    namespace = "http://www.garmin.com/xmlschemas/TrackPointExtension/v1"
    gpx.nsmap["gpxtpx"] = namespace

    track = gpxpy.gpx.GPXTrack()
    track.name = "gpx from keep"
    track.type = sport_type
    gpx.tracks.append(track)

    segment = gpxpy.gpx.GPXTrackSegment()
    track.segments.append(segment)

    for index, point in enumerate(run_points_data, start=1):
        stamp = int(point["timestamp"])
        candidates = {
            start_ms + stamp * 100,  # Relative deciseconds
            stamp * 1000,  # Unix seconds
            stamp * 100,  # Unix deciseconds
            stamp,  # Unix milliseconds
        }
        valid_times = [
            candidate
            for candidate in candidates
            if previous_ms <= candidate <= upper_ms
        ]
        if len(valid_times) != 1:
            raise KeepGPXTimestampError(
                f"Keep activity {activity_id}, point {index}: "
                f"timestamp {stamp} has {len(valid_times)} valid interpretations"
            )

        point_ms = valid_times[0]
        previous_ms = point_ms
        track_point = gpxpy.gpx.GPXTrackPoint(
            latitude=point["latitude"],
            longitude=point["longitude"],
            elevation=point.get("altitude"),
            time=datetime.fromtimestamp(point_ms / 1000, tz=UTC),
        )

        if point.get("hr") is not None:
            extension = ET.Element(f"{{{namespace}}}TrackPointExtension")
            ET.SubElement(extension, f"{{{namespace}}}hr").text = str(point["hr"])
            track_point.extensions.append(extension)

        segment.points.append(track_point)

    return gpx


def parse_points_to_tcx(run_data, run_points_data, sport_type):
    """
    Convert run points data to TCX format.

    Args:
        run_points_data (list of dict): A list of run data points.

    Returns:
        tcx_data (str): TCX data in string format.
    """

    # note that the timestamp of a point is decisecond(分秒)
    fit_start_time = datetime.fromtimestamp(
        run_data.get("startTime") // 1000, tz=UTC
    ).strftime("%Y-%m-%dT%H:%M:%SZ")

    # Root node
    training_center_database = ET.Element(
        "TrainingCenterDatabase",
        {
            "xmlns": "http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2",
            "xmlns:ns5": "http://www.garmin.com/xmlschemas/ActivityGoals/v1",
            "xmlns:ns3": "http://www.garmin.com/xmlschemas/ActivityExtension/v2",
            "xmlns:ns2": "http://www.garmin.com/xmlschemas/UserProfile/v2",
            "xmlns:xsi": "http://www.w3.org/2001/XMLSchema-instance",
            "xmlns:ns4": "http://www.garmin.com/xmlschemas/ProfileExtension/v1",
            "xsi:schemaLocation": "http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2 http://www.garmin.com/xmlschemas/TrainingCenterDatabasev2.xsd",
        },
    )
    # xml tree
    ET.ElementTree(training_center_database)
    # Activities
    activities = ET.Element("Activities")
    training_center_database.append(activities)
    # activity
    activity = ET.Element("Activity", {"Sport": sport_type})
    activities.append(activity)
    # Id
    activity_id = ET.Element("Id")
    activity_id.text = fit_start_time  # Keep use start_time as ID
    activity.append(activity_id)
    # Lap
    activity_lap = ET.Element("Lap", {"StartTime": fit_start_time})
    activity.append(activity_lap)
    # TotalTimeSeconds
    activity_total_time = ET.Element("TotalTimeSeconds")
    activity_total_time.text = str(run_data.get("duration"))
    activity_lap.append(activity_total_time)
    # DistanceMeters
    activity_distance = ET.Element("DistanceMeters")
    activity_distance.text = str(run_data.get("distance"))
    activity_lap.append(activity_distance)
    #       Calories
    activity_calories = ET.Element("Calories")
    activity_calories.text = str(run_data.get("calorie"))
    activity_lap.append(activity_calories)
    # Track
    track = ET.Element("Track")
    activity_lap.append(track)
    for point in run_points_data:
        tp = ET.Element("Trackpoint")
        track.append(tp)
        # Time
        # note that the timestamp of a point is decisecond(分秒)
        time_stamp = datetime.fromtimestamp(
            (run_data.get("startTime") // 1000 + point.get("timestamp") // 10),
            tz=UTC,
        ).strftime("%Y-%m-%dT%H:%M:%SZ")
        time_label = ET.Element("Time")
        time_label.text = time_stamp
        tp.append(time_label)
        # Position
        try:
            position = ET.Element("Position")
            tp.append(position)
            #   LatitudeDegrees
            lati = ET.Element("LatitudeDegrees")
            lati.text = str(point["latitude"])
            position.append(lati)
            #   LongitudeDegrees
            longi = ET.Element("LongitudeDegrees")
            longi.text = str(point["longitude"])
            position.append(longi)
            #  AltitudeMeters
            altitude_meters = ET.Element("AltitudeMeters")
            altitude_meters.text = str(point.get("altitude"))
            tp.append(altitude_meters)
        except KeyError:
            pass
        # HeartRateBpm
        try:
            bpm = ET.Element("HeartRateBpm")
            bpm_value = ET.Element("Value")
            bpm.append(bpm_value)
            bpm_value.text = str(point["hr"])
            tp.append(bpm)
        except KeyError:
            pass
    # write to TCX file
    xml_str = minidom.parseString(ET.tostring(training_center_database))
    return xml_str


def find_nearest_hr(
    hr_data_list, target_time, start_time, threshold=HR_FRAME_THRESHOLD_IN_DECISECOND
):
    """
    Find the nearest heart rate data point to the target time.
    if cannot found suitable HR data within the specified time frame (within 10 seconds by default), there will be no hr data return
    Args:
        heart_rate_data (list of dict): A list of heart rate data points, where each point is a dictionary
            containing at least "timestamp" and "beatsPerMinute" keys.
        target_time (float): The target timestamp for which to find the nearest heart rate data point. Please Note that the unit of target_time is decisecond(分秒),
            means 1/10 of a second ,this is very unusual!! so when we convert a target_time to second we need to divide by 10, and when we convert a target time to millisecond
            we need to times 100.
        start_time (float): The reference start time. the unit of start_time is normal millisecond timestamp
        threshold (float, optional): The maximum allowed time difference to consider a data point as the nearest.
            Default is HR_THRESHOLD, the unit is decisecond(分秒)

    Returns:
        int or None: The heart rate value of the nearest data point, or None if no suitable data point is found.
    """
    closest_element = None
    # init difference value
    min_difference = float("inf")
    if target_time > TIMESTAMP_THRESHOLD_IN_DECISECOND:
        # note that the unit of target_time is decisecond and the unit of start_time is normal millisecond
        target_time = target_time - start_time // 100

    for item in hr_data_list:
        timestamp = item.get("timestamp")

        if not timestamp:
            continue

        difference = abs(timestamp - target_time)

        if difference <= threshold and difference < min_difference:
            closest_element = item
            min_difference = difference

    if closest_element:
        hr = closest_element.get("beatsPerMinute")
        if hr and hr > 0:
            return hr

    return None


def download_keep_gpx(gpx_data, keep_id):
    try:
        print(f"downloading keep_id {keep_id!s} gpx")
        file_path = os.path.join(GPX_FOLDER, str(keep_id) + ".gpx")
        with open(file_path, "w") as fb:
            fb.write(gpx_data)
        return file_path
    except Exception as e:  # noqa: BLE001
        print(f"Something wrong to download keep gpx {e!s}")
        print(f"wrong id {keep_id}")


def download_keep_tcx(tcx_data, keep_id):
    try:
        print(f"downloading keep_id {keep_id!s} tcx")
        file_path = os.path.join(TCX_FOLDER, str(keep_id) + ".tcx")
        with open(file_path, "w") as fb:
            fb.write(tcx_data)
        return file_path
    except Exception as e:  # noqa: BLE001
        print(f"Something wrong to download keep tcx {e!s}")
        print(f"wrong id {keep_id}")


def run_keep_sync(
    email,
    password,
    keep_sports_data_api,
    with_gpx=False,
    with_tcx=False,
    full_sync=False,
):
    generator = Generator(SQL_FILE)
    old_tracks_ids = generator.get_old_tracks_ids()
    new_tracks = get_all_keep_tracks(
        email,
        password,
        old_tracks_ids,
        keep_sports_data_api,
        with_gpx,
        with_tcx,
        full_sync,
    )
    generator.sync_from_app(new_tracks)

    activities_list = generator.load()
    with open(JSON_FILE, "w") as f:
        json.dump(activities_list, f)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("phone_number", help="keep login phone number")
    parser.add_argument("password", help="keep login password")
    parser.add_argument(
        "--sync-types",
        dest="sync_types",
        nargs="+",
        default=KEEP_SPORT_TYPES,
        choices=KEEP_SPORT_TYPES,
        help="Keep sport types to sync (defaults to all supported types)",
    )
    parser.add_argument(
        "--with-gpx",
        dest="with_gpx",
        action="store_true",
        help="get all keep data to gpx and download",
    )
    parser.add_argument(
        "--with-tcx",
        dest="with_tcx",
        action="store_true",
        help="get all keep data to tcx and download",
    )
    parser.add_argument(
        "--full",
        dest="full_sync",
        action="store_true",
        help="re-sync all keep records, not only new ones (repairs historical data)",
    )
    options = parser.parse_args()
    run_keep_sync(
        options.phone_number,
        options.password,
        options.sync_types,
        options.with_gpx,
        options.with_tcx,
        options.full_sync,
    )
