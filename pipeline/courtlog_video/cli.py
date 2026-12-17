"""courtlog-video: command-line entry point. Run `courtlog-video --help`."""
from __future__ import annotations

import argparse
import csv
import datetime as dt
import sys
from pathlib import Path

import cv2
import numpy as np

from . import __version__
from .court import Calibration
from .stats import NET_ZONE_M, BACK_ZONE_M, heatmap, player_stats
from .tracking import N_PLAYERS, Tracks, apply_swaps, find_changeovers, track
from .video import analysis_dir, fingerprint, fmt_time, parse_time, probe, read_frame_at, read_json, write_json

SUMMARY_SCHEMA = 1


def _dir(a) -> Path:
    return analysis_dir(a.video, a.out)


def _cal(d: Path) -> Calibration:
    data = read_json(d / "calibration.json")
    if not data:
        sys.exit("No calibration yet. Run: courtlog-video calibrate <video>")
    return Calibration.from_json(data)


def _settings(d: Path) -> dict:
    return read_json(d / "settings.json", {})


def cmd_frame(a) -> None:
    d = _dir(a)
    out = Path(a.output) if a.output else d / f"frame_{int(parse_time(a.time))}s.jpg"
    cv2.imwrite(str(out), read_frame_at(a.video, parse_time(a.time)))
    print(out)


def cmd_calibrate(a) -> None:
    d = _dir(a)
    frame = read_frame_at(a.video, parse_time(a.time))
    H, W = frame.shape[:2]
    if a.points:
        cal = Calibration(image_size=(W, H), points={k: tuple(v) for k, v in read_json(Path(a.points)).items()})
    else:
        from .calibrate_ui import click_calibration

        cal = click_calibration(frame)
        if cal is None:
            sys.exit("Calibration cancelled; nothing saved.")
    write_json(d / "calibration.json", cal.to_json())
    from .render import calibration_check

    cv2.imwrite(str(d / "calibration_check.jpg"), calibration_check(frame, cal))
    print(f"Saved calibration ({len(cal.points)} points, error {cal.reprojection_error_px():.1f}px) to {d}")
    if cal.reprojection_error_px() > 8:
        print("Warning: that's a large error. Check calibration_check.jpg and consider redoing it.")


def _det_paths(a, d: Path, cal: Calibration):
    from .detect import run_detection

    s = _settings(d)
    start = parse_time(a.start) if getattr(a, "start", None) is not None else s.get("start", 0.0)
    end = parse_time(a.end) if getattr(a, "end", None) is not None else s.get("end")
    s.update({"start": start, "end": end, "fps": a.fps, "mode": a.mode})
    write_json(d / "settings.json", s)
    return run_detection(Path(a.video), d / "cache", cal, sample_fps=a.fps, mode=a.mode, device=a.device, start_s=start, end_s=end)


def cmd_detect(a) -> None:
    d = _dir(a)
    paths = _det_paths(a, d, _cal(d))
    print(f"Detections cached: {len(paths)} file(s) in {d / 'cache'}")


def _load_tracks(d: Path) -> Tracks:
    p = d / "cache" / "tracks.npz"
    if not p.exists():
        sys.exit("No tracks yet. Run: courtlog-video track <video>")
    tr = Tracks.load(p)
    return apply_swaps(tr, read_json(d / "corrections.json", {"swaps": []})["swaps"])


def cmd_track(a) -> None:
    from .detect import load_frames
    from .render import player_sheet

    d = _dir(a)
    cal = _cal(d)
    paths = _det_paths(a, d, cal)
    frames, _ = load_frames(paths, cal)
    tr = track(frames)
    tr.save(d / "cache" / "tracks.npz")
    tr = _load_tracks(d)
    labels = read_json(d / "labels.json", {})
    seen = (~np.isnan(tr.xy[:, :, 0])).mean(axis=0) * 100
    print("Players found: " + ", ".join(f"ID {s + 1} {seen[s]:.0f}% of the time" for s in range(N_PLAYERS)))
    span = tr.t[-1] - tr.t[0] if len(tr.t) else 0
    times = [tr.t[0] + span * f for f in (0.05, 0.35, 0.65, 0.95)] if len(tr.t) else []
    cv2.imwrite(str(d / "players.jpg"), player_sheet(Path(a.video), tr, labels, times, "Who is who? Then run: courtlog-video label <video> --me N --partner N"))
    ev = find_changeovers(tr)
    write_json(d / "changeovers.json", ev)
    for k, e in enumerate(ev):
        img = player_sheet(Path(a.video), tr, labels, [e["start"] - 5, e["end"] + 5],
                           f"Change of ends {k + 1} at {fmt_time(e['start'])}: same person left and right? If not: courtlog-video swap")
        cv2.imwrite(str(d / f"changeover_{k + 1}.jpg"), img)
    print(f"Saved players.jpg and {len(ev)} change-of-ends check(s) in {d}")


def cmd_swap(a) -> None:
    d = _dir(a)
    c = read_json(d / "corrections.json", {"swaps": []})
    c["swaps"].append({"t": parse_time(a.at), "a": a.ids[0] - 1, "b": a.ids[1] - 1})
    write_json(d / "corrections.json", c)
    print(f"From {a.at} onwards, IDs {a.ids[0]} and {a.ids[1]} are swapped. Re-run stats/annotate to see it.")


def cmd_label(a) -> None:
    d = _dir(a)
    labels = read_json(d / "labels.json", {"names": {}})
    if a.me:
        labels["me"] = a.me - 1
        labels["names"][str(a.me - 1)] = a.me_name
    if a.partner:
        labels["partner"] = a.partner - 1
        labels["names"][str(a.partner - 1)] = a.partner_name
    for item in a.name or []:
        i, nm = item.split("=", 1)
        labels["names"][str(int(i) - 1)] = nm
    write_json(d / "labels.json", labels)
    print(f"Labels saved: {labels['names']}")


def cmd_stats(a) -> None:
    from .render import heatmap_image

    d = _dir(a)
    cal = _cal(d)
    tr = _load_tracks(d)
    labels = read_json(d / "labels.json", {"names": {}})
    info = probe(a.video)
    players, cleaned = [], np.full_like(tr.xy, np.nan)
    for s in range(N_PLAYERS):
        st, xy = player_stats(tr.t, tr.xy[:, s])
        cleaned[:, s] = xy
        grid = heatmap(xy)
        name = labels["names"].get(str(s), f"P{s + 1}")
        role = "me" if labels.get("me") == s else "partner" if labels.get("partner") == s else "other"
        players.append({"id": s + 1, "name": name, "role": role, "stats": st.to_json(), "heatmap": {"cellMetres": 0.5, "rows": grid.round(5).tolist()}})
        lines = [f"Distance: {st.distance_m:.0f} m", f"Tracked: {fmt_time(st.observed_s)}",
                 f"Net: {st.net_pct:.0f}%  Mid: {st.transition_pct:.0f}%  Back: {st.back_pct:.0f}%"]
        if st.avg_x is not None:
            lines.append(f"Avg spot: {st.avg_x:.1f} m from left wall,")
            lines.append(f"          {st.avg_y:.1f} m from own baseline")
        cv2.imwrite(str(d / f"heatmap_{s + 1}_{name}.png"), heatmap_image(grid, name, lines))
    with open(d / "tracks.csv", "w", newline="") as f:
        w = csv.writer(f)
        w.writerow(["t"] + [f"{c}{s + 1}" for s in range(N_PLAYERS) for c in ("x", "y")])
        for i, t in enumerate(tr.t):
            w.writerow([f"{t:.2f}"] + ["" if np.isnan(v) else f"{v:.2f}" for v in cleaned[i].ravel()])
    summary = {
        "app": "court-log-video",
        "schemaVersion": SUMMARY_SCHEMA,
        "pipelineVersion": __version__,
        "generatedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "matchId": a.match_id,
        "video": {"fileName": Path(a.video).name, "fingerprint": fingerprint(a.video), "durationSeconds": round(info.duration_s, 2),
                  "fps": round(info.fps, 3), "width": info.width, "height": info.height},
        "analysedRange": {"start": float(tr.t[0]) if len(tr.t) else 0, "end": float(tr.t[-1]) if len(tr.t) else 0},
        "settings": {**_settings(d), "netZoneMetres": NET_ZONE_M, "backZoneMetres": BACK_ZONE_M},
        "calibration": read_json(d / "calibration.json"),
        "changeovers": read_json(d / "changeovers.json", []),
        "corrections": read_json(d / "corrections.json", {"swaps": []})["swaps"],
        "players": players,
    }
    write_json(d / "analysis.json", summary)
    for p in players:
        tag = " (you)" if p["role"] == "me" else " (partner)" if p["role"] == "partner" else ""
        s = p["stats"]
        print(f"ID {p['id']} {p['name']}{tag}: {s['distanceMetres']} m, net {s['zones']['netPct']}%, back {s['zones']['backPct']}%")
    print(f"Saved analysis.json, heatmaps and tracks.csv in {d}")


def cmd_annotate(a) -> None:
    from .render import annotate_video

    d = _dir(a)
    tr = _load_tracks(d)
    start = parse_time(a.start) if a.start is not None else float(tr.t[0])
    out = annotate_video(Path(a.video), d / "annotated.mp4", _cal(d), tr, read_json(d / "labels.json", {"names": {}}), start, parse_time(a.duration))
    print(f"Saved {out}")


def cmd_run(a) -> None:
    d = _dir(a)
    if not (d / "calibration.json").exists():
        a.points = None
        cmd_calibrate(a)
    cmd_track(a)
    cmd_stats(a)
    cmd_annotate(a)


def build_parser() -> argparse.ArgumentParser:
    p = argparse.ArgumentParser(prog="courtlog-video", description="Local padel video analysis for Court Log. Nothing is uploaded.")
    p.add_argument("--version", action="version", version=__version__)
    sub = p.add_subparsers(dest="cmd", required=True)

    def add(name, fn, help_):
        sp = sub.add_parser(name, help=help_)
        sp.add_argument("video", help="path to the match video")
        sp.add_argument("--out", help="analysis folder (default: '<video name>.courtlog' next to the video)")
        sp.set_defaults(fn=fn)
        return sp

    def det_args(sp):
        sp.add_argument("--fps", type=float, default=10.0, help="frames per second to analyse (default 10)")
        sp.add_argument("--mode", choices=["balanced", "lightweight"], default="balanced")
        sp.add_argument("--device", choices=["auto", "cpu", "cuda", "directml", "coreml"], default="auto")
        sp.add_argument("--start", help="only analyse from this time (e.g. 12:30)")
        sp.add_argument("--end", help="only analyse up to this time")

    sp = add("frame", cmd_frame, "save one frame as a picture")
    sp.add_argument("--time", default="10")
    sp.add_argument("-o", "--output")
    sp = add("calibrate", cmd_calibrate, "click the court points to map pixels to metres")
    sp.add_argument("--time", default="10", help="which moment to use for the calibration frame")
    sp.add_argument("--points", help="JSON file of {landmark: [x, y]} instead of clicking")
    det_args(add("detect", cmd_detect, "find players and poses (slow; cached and resumable)"))
    det_args(add("track", cmd_track, "follow the 4 players with stable IDs"))
    sp = add("swap", cmd_swap, "fix a mix-up: swap two IDs from a time onwards")
    sp.add_argument("--at", required=True)
    sp.add_argument("--ids", type=int, nargs=2, required=True)
    sp = add("label", cmd_label, "say which ID is you and your partner")
    sp.add_argument("--me", type=int)
    sp.add_argument("--me-name", default="Me")
    sp.add_argument("--partner", type=int)
    sp.add_argument("--partner-name", default="Partner")
    sp.add_argument("--name", action="append", help="name another player, e.g. --name 3=Sam")
    sp = add("stats", cmd_stats, "work out distance, zones and heatmaps; writes analysis.json")
    sp.add_argument("--match-id", help="Court Log match id to attach to")
    sp = add("annotate", cmd_annotate, "make an annotated sample video")
    sp.add_argument("--start")
    sp.add_argument("--duration", default="60")
    sp = add("run", cmd_run, "calibrate (if needed), track, stats and a sample video in one go")
    det_args(sp)
    sp.add_argument("--time", default="10")
    sp.add_argument("--match-id")
    sp.add_argument("--duration", default="60")
    return p


def main(argv=None) -> None:
    a = build_parser().parse_args(argv)
    a.fn(a)


if __name__ == "__main__":
    main()
