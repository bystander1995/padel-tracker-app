"""Train BallNet and export it to ONNX. Meant for Google Colab (GPU, PyTorch pre-installed).

    courtlog-video train-ball --frames /content/drive/MyDrive/CourtLog/training/frames \
        --labels /content/drive/MyDrive/CourtLog/training/ball.json --out /content/drive/MyDrive/CourtLog/models
"""
from __future__ import annotations

import time
from pathlib import Path

import numpy as np


def peak(hm: np.ndarray, thr: float = 0.5) -> tuple[float, float, float] | None:
    """Ball position (x, y) and confidence from one heatmap, or None."""
    i = int(np.argmax(hm))
    c = float(hm.flat[i])
    if c < thr:
        return None
    y, x = divmod(i, hm.shape[1])
    return float(x), float(y), c


def train(frames: Path, labels: Path, out: Path, epochs: int = 20, batch: int = 8, lr: float = 1e-3,
          val_frac: float = 0.1, width: int = 16, device: str | None = None, max_samples: int | None = None) -> Path:
    import torch
    from torch.utils.data import DataLoader, Subset

    from .data import BallFrames, load_csv_labels, load_padeltracker_ball_json
    from .model import BallNet

    lab = load_csv_labels(labels) if str(labels).endswith(".csv") else load_padeltracker_ball_json(labels)
    ds = BallFrames(frames, lab, augment=True)
    n = len(ds) if max_samples is None else min(len(ds), max_samples)
    if n < 10:
        raise SystemExit(f"Only {n} labelled frame sequences found in {frames}; check the paths.")
    # Split by time (the last part of the match is validation) so neighbouring frames don't leak.
    cut = int(n * (1 - val_frac))
    tr, va = Subset(ds, range(0, cut)), Subset(BallFrames(frames, lab, augment=False), range(cut, n))
    dev = device or ("cuda" if torch.cuda.is_available() else "cpu")
    model = BallNet(width).to(dev)
    opt = torch.optim.AdamW(model.parameters(), lr=lr)
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, T_max=max(1, epochs))
    dl = DataLoader(tr, batch_size=batch, shuffle=True, num_workers=2 if dev == "cuda" else 0, drop_last=False)
    vl = DataLoader(va, batch_size=batch, shuffle=False, num_workers=0)
    out.mkdir(parents=True, exist_ok=True)
    best, best_path = -1.0, out / "ballnet.pt"
    for ep in range(epochs):
        model.train()
        t0, tot = time.time(), 0.0
        for x, y, _ in dl:
            x, y = x.to(dev), y.to(dev)
            p = model(x).clamp(1e-6, 1 - 1e-6)
            # Weighted BCE: the ball is a few pixels in a big image, so up-weight them.
            w = 1.0 + 50.0 * y
            loss = -(w * (y * torch.log(p) + (1 - y) * torch.log(1 - p))).mean()
            opt.zero_grad()
            loss.backward()
            opt.step()
            tot += loss.item() * len(x)
        sched.step()
        acc = evaluate(model, vl, dev)
        print(f"epoch {ep + 1}/{epochs}  loss {tot / max(1, len(tr)):.4f}  val: {acc}  ({time.time() - t0:.0f}s)", flush=True)
        if acc["f1"] > best:
            best = acc["f1"]
            torch.save({"state": model.state_dict(), "width": width}, best_path)
    onnx_path = export_onnx(best_path, out / "ballnet.onnx")
    print(f"Best validation F1 {best:.3f}. Saved {best_path} and {onnx_path}")
    return onnx_path


def evaluate(model, loader, dev, tol_px: float = 5.0) -> dict:
    import torch

    model.eval()
    tp = fp = fn = 0
    with torch.no_grad():
        for x, y, vis in loader:
            p = model(x.to(dev)).cpu().numpy()[:, 0]
            for k in range(len(p)):
                pk = peak(p[k])
                tk = peak(y[k, 0].numpy(), 0.9) if vis[k] > 0 else None
                if pk and tk and np.hypot(pk[0] - tk[0], pk[1] - tk[1]) <= tol_px:
                    tp += 1
                else:
                    fp += int(pk is not None)
                    fn += int(tk is not None)
    prec = tp / max(1, tp + fp)
    rec = tp / max(1, tp + fn)
    return {"precision": round(prec, 3), "recall": round(rec, 3), "f1": round(2 * prec * rec / max(1e-9, prec + rec), 3)}


def export_onnx(pt_path: Path, onnx_path: Path) -> Path:
    import torch

    from . import INPUT_H, INPUT_W, N_FRAMES
    from .model import BallNet

    ck = torch.load(pt_path, map_location="cpu")
    model = BallNet(ck["width"])
    model.load_state_dict(ck["state"])
    model.eval()
    dummy = torch.zeros(1, 3 * N_FRAMES, INPUT_H, INPUT_W)
    torch.onnx.export(model, dummy, str(onnx_path), input_names=["frames"], output_names=["heatmap"],
                      dynamic_axes={"frames": {0: "batch"}, "heatmap": {0: "batch"}}, opset_version=17, dynamo=False)
    return onnx_path
