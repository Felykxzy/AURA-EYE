# Alpha 4 accuracy benchmark

Baseline engine commit: 39047bb4f4d983682771e4bec1cd7b96d67ae818.

Run in a Node.js Linux environment with playwright 1.62.1 and @sparticuz/chromium 133.0.0 installed. Set AURA_ASSETS to a directory with brian.glb, man-rigged-67-52-experimental.glb, three.mjs (Three.js 0.170.0 three.module.js), GLTFLoader.js and BufferGeometryUtils.js (same release). Then run:

```sh
AURA_ASSETS=/absolute/path/to/assets AURA_REPORT=accuracy-report.json node tests/accuracy-benchmark.cjs motion-alpha4.html
```

The benchmark runs nine synthetic poses on each of two rigs, waits 14 animation frames per pose and measures segment direction error, elbow angle error and wrist position error in scene units. The synthetic IK path does not exercise camera inference, latency, live confidence or optical occlusion. This is a baseline, not a pass/fail accuracy certification. Browser errors, missing rig segments or nonfinite direction measurements fail the run. Compare future results under the same conditions. Retain baseline JSON unchanged.
