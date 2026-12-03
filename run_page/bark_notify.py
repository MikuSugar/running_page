"""Queue alerts for newly synced records and retry unsent alerts on the next sync."""

import argparse
import os
from pathlib import Path

import requests

from config import JSON_FILE
from route_review import has_route, load_reviews, read_json, route_verdict, write_json

OUTBOX = Path(__file__).with_name("bark_pending.json")
BARK_URL = "https://api.day.app/push"


def pending_ids():
    return read_json(OUTBOX) if OUTBOX.exists() else []


def save_pending(ids):
    if ids:
        write_json(OUTBOX, ids, indent=2)
    else:
        OUTBOX.unlink(missing_ok=True)


def snapshot(path):
    activities = read_json(JSON_FILE)
    write_json(path, [str(activity["run_id"]) for activity in activities])


def queue(path):
    before = set(read_json(path))
    current = read_json(JSON_FILE)
    pending = pending_ids()
    known = before.union(pending)
    new_ids = [str(activity["run_id"]) for activity in current
               if str(activity["run_id"]) not in known]
    if new_ids:
        save_pending(pending + new_ids)
    print(f"Queued {len(new_ids)} new Bark notifications.")


def route_status(activity, reviews):
    if activity["type"] == "VirtualRun":
        return "不适用（跑步机）"
    if not has_route(activity):
        return "无可绘制轨迹"
    if activity.get("abnormal"):
        return "异常"
    if activity["type"] == "Run" and route_verdict(activity, reviews) is None:
        return "尚未完成 AI 复核（算法未判异常）"
    return "未发现异常"


def notification(activity, reviews, device_key):
    kind = {"Run": "户外跑步", "VirtualRun": "跑步机"}.get(activity["type"], activity["type"])
    body = [activity["start_date_local"],
            f"{kind} · {activity['distance']/1000:.2f} 公里",
            f"用时 {activity['moving_time']}"]
    speed = activity.get("average_speed")
    if speed and speed > 0:
        minutes, seconds = divmod(round(1000 / speed), 60)
        body.append(f"平均配速 {minutes}:{seconds:02d} /公里")
    body.append(f"轨迹 {route_status(activity, reviews)}")
    return {"title": "新运动记录", "body": "\n".join(body),
            "group": "Running Page", "device_key": device_key}


def send():
    pending = pending_ids()
    if not pending:
        print("No Bark notifications to send.")
        return
    key = os.getenv("BARK_DEVICE_KEY")
    if not key:
        print("::warning::Bark notifications remain queued because BARK_DEVICE_KEY is missing.")
        return

    activities = {str(activity["run_id"]): activity for activity in read_json(JSON_FILE)}
    reviews = load_reviews()
    remaining = pending.copy()
    delivered = 0
    for run_id in pending:
        if run_id not in activities:
            print(f"::warning::Bark notification dropped for missing activity {run_id}.")
            remaining.remove(run_id)
            save_pending(remaining)
            continue
        try:
            response = requests.post(
                BARK_URL, json=notification(activities[run_id], reviews, key),
                timeout=(5, 15), allow_redirects=False,
            )
            if response.status_code != 200 or response.json().get("code") != 200:
                print(f"::warning::Bark delivery for {run_id} remains queued (HTTP {response.status_code}).")
                continue
        except (requests.RequestException, ValueError, AttributeError) as error:
            print(f"::warning::Bark delivery for {run_id} remains queued ({type(error).__name__}).")
            continue
        remaining.remove(run_id)
        save_pending(remaining)
        delivered += 1
    print(f"Bark notifications: {delivered} sent, {len(remaining)} pending.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    stages = parser.add_subparsers(dest="stage", required=True)
    for name in ("snapshot", "queue"):
        stages.add_parser(name).add_argument("path", type=Path)
    stages.add_parser("send")
    args = parser.parse_args()
    if args.stage == "send":
        send()
    else:
        {"snapshot": snapshot, "queue": queue}[args.stage](args.path)


if __name__ == "__main__":
    main()
