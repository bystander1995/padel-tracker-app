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


def calibration_from_file(path: Path, size: tuple[int, int]) -> Calibration:
    """Points JSON: either {landmark: [x, y]} or the file the beta app saves ("<video>.calibration.json")."""
    data = read_json(path)
    pts = data["points"] if isinstance(data, dict) and data.get("app") == "court-log-video-calibration" else data
    if isinstance(data, dict) and data.get("video", {}).get("width"):
        vw, vh = data["video"]["width"], data["video"]["height"]
        if (vw, vh) != tuple(size):  # e.g. the phone decoded a rotated or scaled copy
            kx, ky = size[0] / vw, size[1] / vh
            pts = {k: [v[0] * kx, v[1] * ky] for k, v in pts.items()}
    return Calibration(image_size=size, points={k: tuple(v) for k, v in pts.items()})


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
        cal = calibration_from_file(Path(a.points), (W, H))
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
    for i in a.left_handed or []:
        labels.setdefault("rightHanded", {})[str(i - 1)] = False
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
    rallies = read_json(d / "rallies.json", [])
    shots = read_json(d / "shots.json", [])
    in_rally = np.zeros(len(tr.t), bool)
    for r in rallies:
        in_rally |= (tr.t >= r["start"]) & (tr.t <= r["end"])
    thumbs = player_thumbnails(Path(a.video), tr)
    players, cleaned = [], np.full_like(tr.xy, np.nan)
    for s in range(N_PLAYERS):
        st, xy = player_stats(tr.t, tr.xy[:, s])
        cleaned[:, s] = xy
        grid = heatmap(xy)
        name = labels["names"].get(str(s), f"P{s + 1}")
        role = "me" if labels.get("me") == s else "partner" if labels.get("partner") == s else "other"
        entry = {"id": s + 1, "name": name, "role": role, "thumbnail": thumbs[s], "stats": st.to_json(),
                 "heatmap": {"cellMetres": 0.5, "rows": grid.round(5).tolist()}}
        if in_rally.any():
            xr = tr.xy[:, s].copy()
            xr[~in_rally] = np.nan
            st_r, xy_r = player_stats(tr.t, xr)
            entry["ralliesOnly"] = {"stats": st_r.to_json(), "heatmap": {"cellMetres": 0.5, "rows": heatmap(xy_r).round(5).tolist()}}
        mine = [sh for sh in shots if sh["player"] == s + 1]
        entry["shots"] = {k: sum(1 for sh in mine if sh["type"] == k) for k in sorted({sh["type"] for sh in mine})}
        players.append(entry)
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
        "rallies": rallies,
        "ralliesVideo": read_json(d / "rallies_video.json"),
        "shots": shots,
        "tracks": downsample_tracks(tr.t, cleaned),
        "players": players,
    }
    write_json(d / "analysis.json", summary)
    for p in players:
        tag = " (you)" if p["role"] == "me" else " (partner)" if p["role"] == "partner" else ""
        s = p["stats"]
        print(f"ID {p['id']} {p['name']}{tag}: {s['distanceMetres']} m, net {s['zones']['netPct']}%, back {s['zones']['backPct']}%")
    print(f"Saved analysis.json, heatmaps and tracks.csv in {d}")


def downsample_tracks(t: np.ndarray, xy: np.ndarray, hz: float = 2.0) -> dict:
    """Player positions at 2 per second, 0.1 m precision: enough for the app's live mini-map."""
    if not len(t):
        return {"hz": hz, "t0": 0.0, "xy": []}
    grid = np.arange(t[0], t[-1] + 1e-9, 1.0 / hz)
    idx = np.clip(np.searchsorted(t, grid), 0, len(t) - 1)
    rows = []
    for i in idx:
        rows.append([None if np.isnan(v) else round(float(v), 1) for v in xy[i].ravel()])
    return {"hz": hz, "t0": round(float(t[0]), 2), "xy": rows}


def player_thumbnails(video: Path, tr: Tracks, height: int = 96) -> list[str | None]:
    """Small JPEG crop of each player (base64), so the app can ask 'which one is you?'."""
    import base64

    out: list[str | None] = []
    cap = cv2.VideoCapture(str(video))
    for s in range(N_PLAYERS):
        h = tr.boxes[:, s, 3] - tr.boxes[:, s, 1]
        ok_idx = np.flatnonzero(~np.isnan(h))
        if not len(ok_idx):
            out.append(None)
            continue
        j = ok_idx[np.argsort(h[ok_idx])[len(ok_idx) * 3 // 4]]  # a fairly large, typical view
        cap.set(cv2.CAP_PROP_POS_MSEC, tr.t[j] * 1000)
        ok, frame = cap.read()
        if not ok:
            out.append(None)
            continue
        x1, y1, x2, y2 = tr.boxes[j, s]
        pad = 0.1 * (y2 - y1)
        crop = frame[max(0, int(y1 - pad)) : int(y2 + pad), max(0, int(x1 - pad)) : int(x2 + pad)]
        if not crop.size:
            out.append(None)
            continue
        crop = cv2.resize(crop, (max(1, int(crop.shape[1] * height / crop.shape[0])), height))
        out.append("data:image/jpeg;base64," + base64.b64encode(cv2.imencode(".jpg", crop, [cv2.IMWRITE_JPEG_QUALITY, 80])[1]).decode())
    cap.release()
    return out


def cmd_rallies(a) -> None:
    from .rallies import load_audio, detect_hits, segment_rallies, team_speed
    from .stats import fill_gaps, smooth

    d = _dir(a)
    tr = _load_tracks(d)
    info = probe(a.video)
    audio = None if a.no_audio else load_audio(Path(a.video))
    hits = detect_hits(audio)[0] if audio is not None else np.zeros(0)
    xy = np.stack([smooth(tr.t, fill_gaps(tr.t, tr.xy[:, s])) for s in range(N_PLAYERS)], axis=1)
    sp = team_speed(tr.t, xy)
    lo, hi = (tr.t[0], tr.t[-1]) if len(tr.t) else (0, 0)
    hits = hits[(hits >= lo) & (hits <= hi)]
    rallies = [r.to_json() for r in segment_rallies(hits, tr.t, sp, info.duration_s)]
    write_json(d / "rallies.json", rallies)
    np.save(d / "cache" / "audio_hits.npy", hits)
    total = sum(r["end"] - r["start"] for r in rallies)
    src = "sound + movement" if audio is not None else "movement only (no sound / ffmpeg not found)"
    print(f"{len(rallies)} rallies, {fmt_time(total)} of play out of {fmt_time(hi - lo)} ({src}).")


def cmd_ball(a) -> None:
    from .ball.infer import clean_track, track_ball
    from .detect import pick_providers

    d = _dir(a)
    model = Path(a.model) if a.model else None
    if not model or not model.exists():
        sys.exit("No ball model. Train one with `courtlog-video train-ball` (see the Colab notebook) and pass --model.")
    rallies = read_json(d / "rallies.json", [])
    segs = [(r["start"], r["end"]) for r in rallies] or [(0.0, probe(a.video).duration_s)]
    ball = clean_track(track_ball(Path(a.video), model, segs, pick_providers(getattr(a, "device", "auto"))))
    np.save(d / "cache" / "ball.npy", ball)
    print(f"Ball found in {len(ball)} frames.")


def cmd_shots(a) -> None:
    from .ball.infer import direction_changes, fuse_hits
    from .shots import ball_proximity, detect_shots

    d = _dir(a)
    tr = _load_tracks(d)
    rallies = read_json(d / "rallies.json", [])
    labels = read_json(d / "labels.json", {"names": {}})
    handed = {int(k): v for k, v in labels.get("rightHanded", {}).items()}
    ball_path = d / "cache" / "ball.npy"
    ball_info = None
    info = probe(a.video)
    if ball_path.exists():
        ball = np.load(ball_path)
        turns = direction_changes(ball)
        near = lambda t, x, y: ball_proximity(tr, t, (x, y)).max() > np.exp(-1.0)  # noqa: E731
        at_hits, after = {}, {}
        for r in rallies:
            seg = turns[(turns[:, 0] >= r["start"]) & (turns[:, 0] <= r["end"])] if len(turns) else turns
            r["hits"] = fuse_hits(np.array(r["hits"]), seg, near)
            for th in r["hits"]:
                m = np.abs(ball[:, 0] - th) < 0.07 if len(ball) else np.zeros(0, bool)
                if m.any():
                    k = np.flatnonzero(m)[0]
                    at_hits[th] = (float(ball[k, 1]), float(ball[k, 2]))
                after[th] = [tuple(map(float, row[:3])) for row in ball[(ball[:, 0] >= th) & (ball[:, 0] <= th + 1.0)]] if len(ball) else []
        ball_info = {"at_hits": at_hits, "after": after}
        write_json(d / "rallies.json", rallies)
    shots = [s.to_json() for s in detect_shots(tr, rallies, handed, ball_info, info.height)]
    write_json(d / "shots.json", shots)
    kinds = {}
    for sh in shots:
        kinds[sh["type"]] = kinds.get(sh["type"], 0) + 1
    print(f"{len(shots)} shots ({'with' if ball_info else 'without'} ball tracking): {kinds}")


def cmd_export_rallies(a) -> None:
    from .rallies import Rally, export_rallies_video

    d = _dir(a)
    rallies = [Rally(r["start"], r["end"], r["hits"], r["source"]) for r in read_json(d / "rallies.json", [])]
    out = d / rallies_video_name(Path(a.video))
    mapping = export_rallies_video(Path(a.video), rallies, out, d / "cache" / "rally_clips")
    if mapping is None:
        print("Nothing exported (no rallies found, or ffmpeg isn't installed).")
        return
    write_json(d / "rallies_video.json", {"fileName": out.name, "fingerprint": fingerprint(out), "segments": mapping})
    print(f"Saved {out}")


def rallies_video_name(video: Path) -> str:
    return f"{video.stem}_rallies_only.mp4"


def cmd_train_ball(a) -> None:
    from .ball.train import train

    train(Path(a.frames), Path(a.labels), Path(a.out_dir), epochs=a.epochs, batch=a.batch, width=a.width)


VIDEO_EXT = {".mp4", ".mov", ".m4v", ".mkv", ".webm", ".avi"}


def finish(results_dir: Path, original: Path | None, app_file: Path | None) -> None:
    """Report PDF (always) and highlight clips (if you starred points in the app)."""
    from .finish import load_app_data, make_highlights
    from .report import build_report

    analysis = read_json(results_dir / "analysis.json")
    if not analysis:
        print(f"  no analysis.json in {results_dir}")
        return
    app = load_app_data(app_file) if app_file and app_file.exists() else None
    if app_file and app_file.exists() and app is None:
        print(f"  {app_file.name} isn't a Court Log app file; ignoring it.")
    if app and app.get("video", {}).get("fingerprint") not in (None, analysis["video"]["fingerprint"]):
        print(f"  Warning: {app_file.name} was saved for a different video; using it anyway.")
    pdf = build_report(analysis, app, results_dir / "match_report.pdf")
    print(f"  Report: {pdf}")
    rv = (analysis.get("ralliesVideo") or {}).get("fileName")
    clips = make_highlights(analysis, app, results_dir / "highlights", original, results_dir / rv if rv else None)
    if clips:
        print(f"  Highlights: {len(clips) - 1} clip(s) + reel in {results_dir / 'highlights'}")
    elif app and any(p.get("starred") for p in app.get("points", [])):
        print("  Couldn't make highlight clips: neither the original nor the rallies-only video is available.")


def cmd_finish(a) -> None:
    d = Path(a.results_dir)
    finish(d, Path(a.video) if a.video else None, Path(a.app_data) if a.app_data else None)


def cmd_batch(a) -> None:
    """Process every video in a folder that has a calibration file from the app next to it."""
    root = Path(a.folder)
    results = Path(a.results) if a.results else root / "results"
    from .finish import app_data_name

    videos = sorted(p for p in root.iterdir() if p.suffix.lower() in VIDEO_EXT)
    if not videos:
        print(f"No videos in {root}.")
    # Second step: report + highlights for matches you've reviewed in the app (works even if the
    # original video has since been deleted, using the rallies-only video).
    done_stems = set()
    for app_file in sorted(root.glob("*.courtlog-app.json")):
        stem = app_file.name[: -len(".courtlog-app.json")]
        out = results / stem
        report = out / "match_report.pdf"
        if (out / "analysis.json").exists() and (a.redo or not report.exists() or report.stat().st_mtime < app_file.stat().st_mtime):
            print(f"=== {stem}: report and highlights from your app tags ===")
            original = next((v for v in videos if v.stem == stem), None)
            finish(out, original, app_file)
            done_stems.add(stem)
    for v in videos:
        calf = v.with_name(v.stem + ".calibration.json")
        out = results / v.stem
        if not calf.exists():
            print(f"- {v.name}: skipped, no {calf.name} yet (make one in the beta app: More → Prepare a match video).")
            continue
        if (out / "analysis.json").exists() and not a.redo:
            print(f"- {v.name}: already done ({out / 'analysis.json'}). Use --redo to run again.")
            continue
        print(f"=== {v.name} ===")
        ns = argparse.Namespace(video=str(v), out=str(out), points=str(calf), time="0", fps=a.fps, mode=a.mode, device=a.device,
                                start=None, end=None, no_audio=False, model=a.model, match_id=None, duration="60")
        info = probe(v)
        frame_size = (info.width, info.height)
        d = analysis_dir(v, out)
        write_json(d / "calibration.json", calibration_from_file(calf, frame_size).to_json())
        cmd_track(ns)
        cmd_rallies(ns)
        if a.model and Path(a.model).exists():
            cmd_ball(ns)
        cmd_shots(ns)
        if not a.no_rallies_video:
            cmd_export_rallies(ns)
        cmd_stats(ns)
        rallies = read_json(d / "rallies.json", [])
        ns.start = str(rallies[0]["start"]) if rallies else None
        cmd_annotate(ns)
        if v.stem not in done_stems:
            app_file = root / app_data_name(v.stem)
            finish(out, v, app_file if app_file.exists() else None)
        print(f"Done: {out}")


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
    a.no_audio = False
    cmd_rallies(a)
    cmd_shots(a)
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
    sp.add_argument("--left-handed", type=int, action="append", help="ID of a left-handed player (repeatable)")
    sp = add("stats", cmd_stats, "work out distance, zones and heatmaps; writes analysis.json")
    sp.add_argument("--match-id", help="Court Log match id to attach to")
    sp = add("annotate", cmd_annotate, "make an annotated sample video")
    sp.add_argument("--start")
    sp.add_argument("--duration", default="60")
    sp = add("rallies", cmd_rallies, "find rallies vs dead time from sound and movement")
    sp.add_argument("--no-audio", action="store_true", help="use movement only")
    sp = add("ball", cmd_ball, "track the ball with a trained model (phase 4)")
    sp.add_argument("--model", help="ballnet.onnx from train-ball")
    sp.add_argument("--device", choices=["auto", "cpu", "cuda", "directml", "coreml"], default="auto")
    add("shots", cmd_shots, "who hit each shot and a rough shot type")
    add("export-rallies", cmd_export_rallies, "make a 'rallies only' video (needs ffmpeg)")

    bp = sub.add_parser("batch", help="process every video in a folder that has a calibration file (Google Drive / Colab)")
    bp.add_argument("folder")
    bp.add_argument("--results", help="where results go (default: <folder>/results)")
    bp.add_argument("--model", help="ball model (.onnx), optional")
    bp.add_argument("--fps", type=float, default=10.0)
    bp.add_argument("--mode", choices=["balanced", "lightweight"], default="balanced")
    bp.add_argument("--device", choices=["auto", "cpu", "cuda", "directml", "coreml"], default="auto")
    bp.add_argument("--redo", action="store_true")
    bp.add_argument("--no-rallies-video", action="store_true")
    bp.set_defaults(fn=cmd_batch)

    fp = sub.add_parser("finish", help="match report PDF and highlight clips (after tagging in the app)")
    fp.add_argument("results_dir", help="the video's results folder (with analysis.json)")
    fp.add_argument("--app-data", help="'<video>.courtlog-app.json' saved from the beta app")
    fp.add_argument("--video", help="original video, if you still have it")
    fp.set_defaults(fn=cmd_finish)

    tp = sub.add_parser("train-ball", help="train the ball model (needs PyTorch; use the Colab notebook)")
    tp.add_argument("--frames", required=True, help="folder of frame images")
    tp.add_argument("--labels", required=True, help="PadelTracker100 ball JSON or a CSV frame,x,y,visible")
    tp.add_argument("--out-dir", required=True, help="where to save ballnet.pt / ballnet.onnx")
    tp.add_argument("--epochs", type=int, default=20)
    tp.add_argument("--batch", type=int, default=8)
    tp.add_argument("--width", type=int, default=16)
    tp.set_defaults(fn=cmd_train_ball)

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
