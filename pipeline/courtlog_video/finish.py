"""Second step, after you've used the app: highlight clips, a highlights reel and the match report.

Reads '<video name>.courtlog-app.json', which the beta app saves to Drive (who's who, point tags, stars).
"""
from __future__ import annotations

from pathlib import Path

from .rallies import cut_and_join, have_ffmpeg
from .video import read_json

APP_DATA_ID = "court-log-video-app-data"


def app_data_name(video_stem: str) -> str:
    return f"{video_stem}.courtlog-app.json"


def load_app_data(path: Path) -> dict | None:
    d = read_json(path)
    if not isinstance(d, dict) or d.get("app") != APP_DATA_ID:
        return None
    return d


def display_names(analysis: dict, app: dict | None) -> list[str]:
    me = (app or {}).get("meId")
    partner = (app or {}).get("partnerId")
    if me is None:
        me = next((p["id"] for p in analysis["players"] if p.get("role") == "me"), None)
    if partner is None:
        partner = next((p["id"] for p in analysis["players"] if p.get("role") == "partner"), None)
    out, opp = [], 0
    for p in analysis["players"]:
        if p["id"] == me:
            out.append("You")
        elif p["id"] == partner:
            out.append("Partner")
        elif me and partner:
            out.append(f"Opponent {'AB'[opp]}")
            opp += 1
        else:
            out.append(f"P{p['id']}")
    return out


def starred_points(app: dict | None) -> list[int]:
    return sorted(p["rallyIndex"] for p in (app or {}).get("points", []) if p.get("starred"))


def make_highlights(analysis: dict, app: dict | None, out_dir: Path, original: Path | None, rallies_video: Path | None) -> list[Path]:
    """One clip per starred point, plus 'highlights_reel.mp4'. Uses the original video if it's still
    there, otherwise the rallies-only video and its time map."""
    stars = starred_points(app)
    if not stars or not have_ffmpeg():
        return []
    rallies = analysis.get("rallies", [])
    rv = analysis.get("ralliesVideo") or {}
    seg_by_rally = {s.get("rally", i): s for i, s in enumerate(rv.get("segments", []))}
    if original is not None and original.exists():
        src = original
        pairs = [(k, (rallies[k]["start"], rallies[k]["end"])) for k in stars if k < len(rallies)]
    elif rallies_video is not None and rallies_video.exists() and seg_by_rally:
        src = rallies_video
        pairs = [(k, (seg_by_rally[k]["outStart"], seg_by_rally[k]["outEnd"])) for k in stars if k in seg_by_rally and k < len(rallies)]
    else:
        return []
    if not pairs:
        return []
    spans = [sp for _, sp in pairs]
    out_dir.mkdir(parents=True, exist_ok=True)
    clips = []
    work = out_dir / ".parts"
    for k, (a, b) in pairs:
        clip = out_dir / f"highlight_point{k + 1:03d}_{int(rallies[k]['start'] // 60)}m{int(rallies[k]['start'] % 60):02d}s.mp4"
        if not clip.exists():
            cut_and_join(src, [(a, b)], clip, work, f"p{k}")
        clips.append(clip)
    reel = out_dir / "highlights_reel.mp4"
    cut_and_join(src, spans, reel, work, "reel")
    return clips + [reel]
