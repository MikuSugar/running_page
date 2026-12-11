"""Send Bark notifications for new activities and AI review failures."""

import argparse
import json
import os
from pathlib import Path

import requests
from activity_types import is_treadmill_run

from config import JSON_FILE

OUTBOX = Path(__file__).with_name("bark_pending.json")
BARK_URL = "https://api.day.app/push"


def pending_ids():
    return json.loads(OUTBOX.read_text(encoding="utf-8")) if OUTBOX.exists() else []


def save_pending(ids):
    from route_review import write_json

    if ids:
        write_json(OUTBOX, ids, indent=2)
    else:
        OUTBOX.unlink(missing_ok=True)


def snapshot(path):
    from route_review import read_json, write_json

    activities = read_json(JSON_FILE)
    write_json(path, [str(activity["run_id"]) for activity in activities])


def queue(path):
    from route_review import read_json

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
    from route_review import has_route, route_verdict

    if is_treadmill_run(activity["type"], activity.get("subtype")):
        return "不适用（跑步机）"
    if not has_route(activity):
        return "无可绘制轨迹"
    if activity.get("abnormal"):
        return "异常"
    if activity["type"] == "Run" and route_verdict(activity, reviews) is None:
        return "尚未完成 AI 复核（算法未判异常）"
    return "未发现异常"


def notification(activity, reviews, device_key):
    kind = activity["type"]
    if is_treadmill_run(kind, activity.get("subtype")):
        kind = "跑步机"
    elif kind == "Run":
        kind = "户外跑步"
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


def post_bark(payload):
    try:
        response = requests.post(
            BARK_URL, json=payload, timeout=(5, 15), allow_redirects=False,
        )
        if response.status_code != 200 or response.json().get("code") != 200:
            return f"HTTP {response.status_code}"
    except (requests.RequestException, ValueError, AttributeError) as error:
        return type(error).__name__
    return None


def send():
    from route_review import load_reviews, read_json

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
        error = post_bark(notification(activities[run_id], reviews, key))
        if error:
            print(f"::warning::Bark delivery for {run_id} remains queued ({error}).")
            continue
        remaining.remove(run_id)
        save_pending(remaining)
        delivered += 1
    print(f"Bark notifications: {delivered} sent, {len(remaining)} pending.")


def ai_alert(path):
    if os.getenv("ROUTE_REVIEW_OUTCOME") == "failure":
        body = "AI 轨迹复核步骤意外退出，请查看 CI 日志。"
    else:
        try:
            report = json.loads(path.read_text(encoding="utf-8"))
            issues = report["issues"].items()
            pending = report["pending"]
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            body = "AI 轨迹复核未生成有效报告，请查看 CI 日志。"
        else:
            if not issues:
                print("No AI route review issues to report to Bark.")
                return
            lines = [f"还有 {pending} 条轨迹待复核，将在下次同步重试。"]
            lines.extend(f"{issue} ×{count}" if count > 1 else issue for issue, count in issues)
            body = "\n".join(lines)

    key = os.getenv("BARK_DEVICE_KEY")
    if not key:
        print("::warning::Cannot send the AI review alert because BARK_DEVICE_KEY is missing.")
        return
    payload = {"title": "AI 轨迹复核告警", "body": body,
               "group": "Running Page CI", "device_key": key}
    run_url = os.getenv("ACTIONS_RUN_URL")
    if run_url:
        payload["url"] = run_url
    error = post_bark(payload)
    if error:
        print(f"::warning::Could not send the AI route review alert to Bark ({error}).")
    else:
        print("Sent AI route review alert to Bark.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    stages = parser.add_subparsers(dest="stage", required=True)
    for name in ("snapshot", "queue", "ai-alert"):
        stages.add_parser(name).add_argument("path", type=Path)
    stages.add_parser("send")
    args = parser.parse_args()
    if args.stage == "send":
        send()
    else:
        {"snapshot": snapshot, "queue": queue, "ai-alert": ai_alert}[args.stage](args.path)


if __name__ == "__main__":
    main()
