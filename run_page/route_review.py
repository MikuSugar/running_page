"""Persist AI verdicts for the exact geometry rendered on the running map."""

import argparse
import base64
import hashlib
import json
import math
import os
import uuid
from collections import Counter
from io import BytesIO
from pathlib import Path
from tempfile import NamedTemporaryFile

import polyline
import requests
from activity_types import is_treadmill_run

from config import JSON_FILE

REVIEWS_FILE = Path(__file__).with_name("route_reviews.json")
SIZE = 768
MAPBOX_URL = "https://api.mapbox.com/styles/v1/mapbox/streets-v12/static"
AI_URL = "https://opencode.ai/inference/go/openai/v1/chat/completions"
MODEL = "deepseek-v4.1-flash"
PROMPT = (
    "图中玫红线是一次运动的 GPS 轨迹。结合运动类型和地图判断是否有明显 GPS 漂移，"
    "严重到应从总览隐藏整条轨迹。陆上运动持续偏入开阔水面且没有可见的桥或道路支撑，"
    "可能是漂移。水上运动的轨迹经过水面属于正常情况。"
    "正常过桥、贴岸的小误差、仅离开已标注道路或图面不足以判断时均为false。"
    "只返回JSON对象，唯一字段abnormal为布尔值。"
)


def read_json(path):
    return json.loads(Path(path).read_text(encoding="utf-8"))


def write_json(path, value, *, indent=None, sort_keys=False):
    path = Path(path)
    temp = None
    try:
        with NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as file:
            temp = Path(file.name)
            json.dump(value, file, indent=indent, sort_keys=sort_keys)
            if indent:
                file.write("\n")
        temp.chmod(path.stat().st_mode & 0o777 if path.exists() else 0o644)
        temp.replace(path)
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)


def load_reviews():
    return read_json(REVIEWS_FILE) if REVIEWS_FILE.exists() else {}


def has_route(activity):
    return not is_treadmill_run(activity.get("type"), activity.get("subtype")) and bool(
        activity.get("summary_polyline") and activity.get("segments")
    )


def route_fingerprint(activity):
    geometry = (activity["summary_polyline"], activity["segments"])
    return hashlib.sha256(json.dumps(geometry, separators=(",", ":")).encode()).hexdigest()


def route_verdict(activity, reviews):
    if not has_route(activity):
        return None
    review = reviews.get(str(activity["run_id"]))
    if (
        review
        and review.get("type", "Run") == activity["type"]
        and review["route"] == route_fingerprint(activity)
    ):
        return review["abnormal"]
    return None


def apply_route_review(activity, reviews):
    verdict = route_verdict(activity, reviews)
    # Only a manual review of this exact route can clear a rule-based flag.
    if verdict is True or (
        verdict is False and reviews[str(activity["run_id"])].get("source") == "manual"
    ):
        activity["abnormal"] = verdict
    return activity


def save_verdict(activity, reviews, verdict):
    reviews[str(activity["run_id"])] = {
        "type": activity["type"],
        "route": route_fingerprint(activity),
        "abnormal": verdict,
    }


def mercator_y(latitude):
    latitude = min(85.05112878, max(-85.05112878, latitude))
    return math.asinh(math.tan(math.radians(latitude))) / (2 * math.pi)


def route_pixels(activity):
    decoded = polyline.decode(activity["summary_polyline"])
    anchor_lon = decoded[activity["segments"][0][0]][1]
    segments = [[(((lon - anchor_lon + 180) % 360 - 180) / 360, mercator_y(lat))
                 for lat, lon in decoded[start:end+1]]
                for start, end in activity["segments"]]
    xs, ys = zip(*(point for segment in segments for point in segment))
    x_min, x_max, y_min, y_max = min(xs), max(xs), min(ys), max(ys)
    center_x, center_y = (x_min + x_max) / 2, (y_min + y_max) / 2
    span = max(x_max - x_min, y_max - y_min, 1e-9)
    zoom = min(17, math.floor(4 * math.log2(592 / (512 * span))) / 4)
    scale = 512 * 2 ** zoom
    lon = (anchor_lon + center_x * 360 + 180) % 360 - 180
    lat = math.degrees(math.atan(math.sinh(2 * math.pi * center_y)))
    pixels = [[(round(SIZE / 2 + scale * (x - center_x)), round(SIZE / 2 - scale * (y - center_y)))
               for x, y in segment] for segment in segments]
    return f"{lon:.7f},{lat:.7f},{zoom:g}", pixels


class ReviewError(Exception):
    def __init__(self, service, status=None):
        self.service = service
        self.status = status
        super().__init__(f"{service} HTTP {status}" if status is not None else service)

    def alert_reason(self):
        if self.status is None:
            return self.service
        reason = {
            401: "认证失败",
            402: "额度不足或账单受限",
            403: "权限拒绝",
            429: "额度或调用频率受限",
        }.get(self.status, "请求失败")
        return f"{self.service} {reason}（HTTP {self.status}）"


def render_route(activity, mapbox_token):
    from PIL import Image, ImageDraw

    camera, segments = route_pixels(activity)
    response = requests.get(
        f"{MAPBOX_URL}/{camera}/{SIZE}x{SIZE}",
        params={"access_token": mapbox_token},
        timeout=(5, 25),
        allow_redirects=False,
    )
    if response.status_code != 200:
        raise ReviewError("Mapbox", response.status_code)
    with Image.open(BytesIO(response.content)) as base:
        if base.size != (SIZE, SIZE):
            raise ReviewError("Mapbox 静态图尺寸异常")
        overlay = Image.new("RGBA", base.size)
        draw = ImageDraw.Draw(overlay)
        for segment in segments:
            draw.line(segment, width=5, fill=(209, 26, 103, 225), joint="curve")
        output = BytesIO()
        Image.alpha_composite(base.convert("RGBA"), overlay).convert("RGB").save(output, "PNG")
    return output.getvalue()


def judge_image(image, api_key, activity_type):
    image_url = "data:image/png;base64," + base64.b64encode(image).decode()
    response = requests.post(
        AI_URL,
        headers={
            "Authorization": f"Bearer {api_key}",
            "User-Agent": "RunningPageRouteReview/1.0",
            "x-opencode-session": str(uuid.uuid4()),
        },
        json={
            "model": MODEL,
            "messages": [{"role": "user", "content": [
                {"type": "text", "text": f"运动类型：{activity_type}。{PROMPT}"},
                {"type": "image_url", "image_url": {"url": image_url}},
            ]}],
            "temperature": 0,
            "thinking": {"type": "disabled"},
            "max_tokens": 64,
            "response_format": {"type": "json_object"},
        },
        timeout=(5, 35),
        allow_redirects=False,
    )
    if response.status_code != 200:
        raise ReviewError("OpenCode Go", response.status_code)
    try:
        result = response.json()
        choice = result["choices"][0]
        answer = json.loads(choice["message"]["content"])
    except (ValueError, KeyError, IndexError, TypeError):
        raise ReviewError("AI 返回的判定格式异常") from None
    if (result.get("model") != MODEL or choice.get("finish_reason") != "stop"
            or not isinstance(answer, dict) or set(answer) != {"abnormal"}
            or type(answer["abnormal"]) is not bool):
        raise ReviewError("AI 返回的判定格式异常")
    return answer["abnormal"]


def review_pending():
    activities = read_json(JSON_FILE)
    reviews = load_reviews()
    pending = [activity for activity in activities
               if activity.get("abnormal") is False
               and has_route(activity) and route_verdict(activity, reviews) is None]
    if not pending:
        print("No GPS routes awaiting AI review.")
        return {"pending": 0, "issues": {}}
    api_key = os.getenv("OC_GO_AI_GITHUB_KEY")
    mapbox_token = os.getenv("MAPBOX_STATIC_TOKEN")
    if not api_key or not mapbox_token:
        print("::warning::AI route review skipped because a required Actions secret is missing.")
        missing = [name for name, value in (("OC_GO_AI_GITHUB_KEY", api_key),
                                            ("MAPBOX_STATIC_TOKEN", mapbox_token)) if not value]
        return {"pending": len(pending), "issues": {f"缺少 Actions Secret {name}": 1 for name in missing}}

    reviewed = flagged = 0
    issues = Counter()
    for activity in reversed(pending):
        try:
            verdict = judge_image(render_route(activity, mapbox_token), api_key, activity["type"])
        except ReviewError as error:
            print(f"::warning::AI review pending for activity {activity['run_id']}: {error}")
            issues[error.alert_reason()] += 1
            if error.status in {401, 402, 403, 429}:
                break
            continue
        except requests.RequestException as error:
            print(f"::warning::AI review pending for activity {activity['run_id']}: {type(error).__name__}")
            issues["复核请求超时" if isinstance(error, requests.Timeout) else "复核网络请求失败"] += 1
            continue
        except (OSError, ValueError, KeyError, IndexError, TypeError) as error:
            print(f"::warning::AI review pending for activity {activity['run_id']}: {type(error).__name__}")
            issues["轨迹、地图或 AI 返回的数据格式异常"] += 1
            continue
        save_verdict(activity, reviews, verdict)
        apply_route_review(activity, reviews)
        reviewed += 1
        flagged += int(verdict)
    if reviewed:
        write_json(REVIEWS_FILE, reviews, indent=2, sort_keys=True)
        if flagged:
            write_json(JSON_FILE, activities)
    remaining = len(pending) - reviewed
    print(f"AI route review: {reviewed} completed, {flagged} abnormal, {remaining} pending.")
    return {"pending": remaining, "issues": issues}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--report", type=Path)
    args = parser.parse_args()
    report = review_pending()
    if args.report:
        write_json(args.report, report)
