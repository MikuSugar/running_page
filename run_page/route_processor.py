import polyline
from haversine import haversine

# A jump larger than this means missing GPS data, not a straight running line.
GAP_SPLIT_MIN_METERS = 100.0
GAP_SPLIT_STEP_FACTOR = 20.0
# Hide tracks whose total geometry is clearly not a real run from the heatmap.
ABNORMAL_PATH_RATIO = 1.5
# Also hide a drawn geometry that is wildly longer than the recorded run.
MAX_DRAWN_PATH_RATIO = 3.0
# A single jump of this size is a teleport in the data, not a run.
ABNORMAL_TELEPORT_METERS = 1000.0


def _segment_ranges(points, steps):
    sorted_steps = sorted(steps)
    median_step = sorted_steps[len(sorted_steps) // 2]
    gap_threshold = max(GAP_SPLIT_MIN_METERS, GAP_SPLIT_STEP_FACTOR * median_step)

    segments = []
    start = 0
    for index, step in enumerate(steps):
        if step > gap_threshold:
            # keep at least two points, otherwise the line draws nothing
            if index > start:
                segments.append([start, index])
            start = index + 1
    if start < len(points) - 1:
        segments.append([start, len(points) - 1])
    return segments


def add_path_info(activity):
    """Attach split segment ranges and the abnormal flag to an activity dict.

    The frontend slices the decoded polyline by these ranges instead of running
    distance and median calculations on every render.
    """
    polyline_str = activity.get("summary_polyline") or ""
    distance = activity.get("distance") or 0
    try:
        points = polyline.decode(polyline_str) if polyline_str else []
    except Exception:
        points = []

    if (
        len(points) < 2
        or distance <= 0
        or activity.get("type") == "VirtualRun"
        or (
            activity.get("type") == "Run"
            and activity.get("subtype") in {"indoor", "treadmill"}
        )
        or any(not (-90 <= lat <= 90 and -180 <= lon <= 180) for lat, lon in points)
    ):
        activity["segments"] = []
        activity["abnormal"] = False
        return activity

    steps = [
        haversine(points[index], points[index + 1]) * 1000
        for index in range(len(points) - 1)
    ]
    segments = _segment_ranges(points, steps)
    raw_length = sum(steps)
    drawn_length = sum(sum(steps[start:end]) for start, end in segments if end > start)
    max_step = max(steps)
    activity["segments"] = segments
    activity["abnormal"] = (
        raw_length > distance * ABNORMAL_PATH_RATIO
        or drawn_length > distance * MAX_DRAWN_PATH_RATIO
        or max_step > ABNORMAL_TELEPORT_METERS
    )
    return activity
