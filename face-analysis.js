/* ===== StrokeGuard — Face Analysis with MediaPipe Face Mesh ===== */
class FaceAnalysis {
  constructor() {
    this.faceMesh = null;
    this.camera = null;
    this.videoEl = null;
    this.canvasEl = null;
    this.ctx = null;
    this.isRunning = false;
    this.lastResult = null;
    this.onResult = null;
    this.readings = [];
    // Key landmark indices for symmetry
    this.pairs = {
      mouthL: 61, mouthR: 291, noseTip: 1, noseBridge: 6,
      eyeOuterL: 33, eyeOuterR: 263, eyeInnerL: 133, eyeInnerR: 362,
      eyebrowL: 70, eyebrowR: 300, eyeTopL: 159, eyeTopR: 386,
      eyeBotL: 145, eyeBotR: 374, chin: 152,
      cheekL: 234, cheekR: 454, jawL: 172, jawR: 397
    };
  }

  async init(videoEl, canvasEl) {
    this.videoEl = videoEl;
    this.canvasEl = canvasEl;
    this.ctx = canvasEl.getContext('2d');

    this.faceMesh = new FaceMesh({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh@0.4/${file}`
    });

    this.faceMesh.setOptions({
      maxNumFaces: 1,
      refineLandmarks: true,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });

    this.faceMesh.onResults((r) => this._onResults(r));
    await this.faceMesh.initialize();
  }

  async start() {
    this.isRunning = true;
    this.readings = [];
    this.camera = new Camera(this.videoEl, {
      onFrame: async () => {
        if (this.isRunning) await this.faceMesh.send({ image: this.videoEl });
      },
      width: 640, height: 480, facingMode: 'user'
    });
    await this.camera.start();
  }

  stop() {
    this.isRunning = false;
    if (this.camera) { this.camera.stop(); this.camera = null; }
  }

  _onResults(results) {
    const { ctx, canvasEl } = this;
    ctx.save();
    ctx.clearRect(0, 0, canvasEl.width, canvasEl.height);
    ctx.drawImage(results.image, 0, 0, canvasEl.width, canvasEl.height);

    if (results.multiFaceLandmarks && results.multiFaceLandmarks.length > 0) {
      const lm = results.multiFaceLandmarks[0];
      this._drawMesh(lm);
      const score = this._calcSymmetry(lm);
      this.readings.push(score);
      this.lastResult = { score, landmarks: lm, timestamp: Date.now() };
      if (this.onResult) this.onResult(this.lastResult);
    }
    ctx.restore();
  }

  _drawMesh(landmarks) {
    const { ctx, canvasEl } = this;
    // Draw face mesh connections
    drawConnectors(ctx, landmarks, FACEMESH_TESSELATION, { color: 'rgba(56,189,248,0.15)', lineWidth: 0.5 });
    drawConnectors(ctx, landmarks, FACEMESH_RIGHT_EYE, { color: '#10B981', lineWidth: 1 });
    drawConnectors(ctx, landmarks, FACEMESH_LEFT_EYE, { color: '#10B981', lineWidth: 1 });
    drawConnectors(ctx, landmarks, FACEMESH_FACE_OVAL, { color: 'rgba(56,189,248,0.4)', lineWidth: 1 });
    drawConnectors(ctx, landmarks, FACEMESH_LIPS, { color: '#F59E0B', lineWidth: 1.5 });

    // Draw key points
    const keyPoints = [this.pairs.mouthL, this.pairs.mouthR, this.pairs.noseTip,
      this.pairs.eyeOuterL, this.pairs.eyeOuterR, this.pairs.eyebrowL, this.pairs.eyebrowR];
    keyPoints.forEach(i => {
      const p = landmarks[i];
      ctx.beginPath();
      ctx.arc(p.x * canvasEl.width, p.y * canvasEl.height, 3, 0, Math.PI * 2);
      ctx.fillStyle = '#38BDF8';
      ctx.fill();
    });
  }

  _dist(lm, i1, i2) {
    const a = lm[i1], b = lm[i2];
    return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2 + (a.z - b.z) ** 2);
  }

  _calcSymmetry(lm) {
    const p = this.pairs;

    // Distance from midline for symmetric pairs
    const measurements = [
      { l: this._dist(lm, p.mouthL, p.noseBridge), r: this._dist(lm, p.mouthR, p.noseBridge), w: 3 },
      { l: this._dist(lm, p.eyeOuterL, p.noseBridge), r: this._dist(lm, p.eyeOuterR, p.noseBridge), w: 2 },
      { l: this._dist(lm, p.eyebrowL, p.noseBridge), r: this._dist(lm, p.eyebrowR, p.noseBridge), w: 1.5 },
      { l: this._dist(lm, p.cheekL, p.noseBridge), r: this._dist(lm, p.cheekR, p.noseBridge), w: 1 },
      { l: this._dist(lm, p.jawL, p.noseBridge), r: this._dist(lm, p.jawR, p.noseBridge), w: 1 },
      // Eye openness
      { l: this._dist(lm, p.eyeTopL, p.eyeBotL), r: this._dist(lm, p.eyeTopR, p.eyeBotR), w: 2 },
    ];

    let totalW = 0, totalScore = 0;
    measurements.forEach(m => {
      const ratio = Math.min(m.l, m.r) / Math.max(m.l, m.r);
      totalScore += ratio * m.w;
      totalW += m.w;
    });

    const rawSymmetry = totalScore / totalW; // 0..1
    // Map to 0-100 with sensitivity tuning
    // Perfect symmetry ~0.95+ is normal, below 0.85 is concerning
    const score = Math.max(0, Math.min(100, ((rawSymmetry - 0.7) / 0.3) * 100));
    return Math.round(score);
  }

  getAverageScore() {
    if (!this.readings.length) return 0;
    const recent = this.readings.slice(-30); // last 30 frames
    return Math.round(recent.reduce((a, b) => a + b, 0) / recent.length);
  }

  getDetailedResult() {
    return {
      averageScore: this.getAverageScore(),
      readings: this.readings.length,
      lastResult: this.lastResult
    };
  }
}
