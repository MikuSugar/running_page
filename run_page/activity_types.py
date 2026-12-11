RUN_TYPES = ("Run", "VirtualRun")
DISTANCE_SPORT_TYPES = RUN_TYPES + (
    "TrailRun",
    "Ride",
    "MountainBikeRide",
    "VirtualRide",
    "Walk",
    "IndoorWalk",
    "indoorWalking",
    "Hike",
    "Hiking",
)


def is_treadmill_run(activity_type, subtype=None):
    return activity_type == "VirtualRun" or (
        activity_type == "Run" and subtype in {"treadmill", "indoor"}
    )


def normalize_running_fields(activity_type, subtype, name):
    if activity_type == "VirtualRun":
        activity_type, subtype = "Run", "treadmill"
    if is_treadmill_run(activity_type, subtype) and name == "VirtualRun from keep":
        name = "Run from keep"
    return activity_type, subtype, name
