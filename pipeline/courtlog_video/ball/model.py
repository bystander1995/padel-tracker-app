"""BallNet: compact U-Net that turns 3 stacked RGB frames into a ball heatmap. Needs PyTorch."""
from __future__ import annotations

import torch
from torch import nn

from . import N_FRAMES


def _block(cin: int, cout: int) -> nn.Sequential:
    return nn.Sequential(
        nn.Conv2d(cin, cout, 3, padding=1, bias=False), nn.BatchNorm2d(cout), nn.ReLU(inplace=True),
        nn.Conv2d(cout, cout, 3, padding=1, bias=False), nn.BatchNorm2d(cout), nn.ReLU(inplace=True),
    )


class BallNet(nn.Module):
    def __init__(self, width: int = 16):
        super().__init__()
        c = [width, width * 2, width * 4, width * 8]
        self.e1 = _block(3 * N_FRAMES, c[0])
        self.e2 = _block(c[0], c[1])
        self.e3 = _block(c[1], c[2])
        self.mid = _block(c[2], c[3])
        self.d3 = _block(c[3] + c[2], c[2])
        self.d2 = _block(c[2] + c[1], c[1])
        self.d1 = _block(c[1] + c[0], c[0])
        self.head = nn.Conv2d(c[0], 1, 1)
        self.pool = nn.MaxPool2d(2)
        self.up = nn.Upsample(scale_factor=2, mode="bilinear", align_corners=False)

    def forward(self, x: torch.Tensor) -> torch.Tensor:  # x: (B, 9, H, W) in 0..1
        e1 = self.e1(x)
        e2 = self.e2(self.pool(e1))
        e3 = self.e3(self.pool(e2))
        m = self.mid(self.pool(e3))
        d3 = self.d3(torch.cat([self.up(m), e3], 1))
        d2 = self.d2(torch.cat([self.up(d3), e2], 1))
        d1 = self.d1(torch.cat([self.up(d2), e1], 1))
        return torch.sigmoid(self.head(d1))  # (B, 1, H, W)
