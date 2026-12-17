"""Ball tracking (phase 4).

A small TrackNet-style network (after Huang et al., "TrackNet", 2019, idea only, original code):
three consecutive frames in, a heatmap of where the ball is out.
Training needs PyTorch (pre-installed on Google Colab). Running a trained model only needs
ONNX Runtime, so the normal pipeline install stays small.
"""
INPUT_W, INPUT_H = 512, 288
N_FRAMES = 3
