/* ===== StrokeGuard — Arm Analysis with MediaPipe Pose ===== */
class ArmAnalysis {
  constructor() {
    this.pose = null;
    this.camera = null;
    this.videoEl = null;
    this.canvasEl = null;
    this.ctx = null;
    this.isRunning = false;
    this.onUpdate = null;

    // Tracking data
    this.readings = [];        // Array of { left, right, timestamp }
    this.baselineLeft = null;  // Initial left wrist Y when arms first raised
    this.baselineRight = null; // Initial right wrist Y when arms first raised
    this.armsDetected = false;
    this.driftResult = 'normal'; // 'normal' | 'left' | 'right' | 'both'

    // Pose landmark indices (MediaPipe Pose)
    this.LM = {
      LEFT_SHOULDER: 11, RIGHT_SHOULDER: 12,
      LEFT_ELBOW: 13, RIGHT_ELBOW: 14,
      LEFT_WRIST: 15, RIGHT_WRIST: 16,
      LEFT_HIP: 23, RIGHT_HIP: 24,
      NOSE: 0
    };

    // Thresholds
    this.RAISE_THRESHOLD = 0.08;  // Arms must be within this Y-range of shoulders to count as raised
    this.DRIFT_THRESHOLD = 0.06;  // Y-drift from baseline to count as "dropped"
  }

  async init(videoEl, canvasEl) {
    this.videoEl = videoEl;
    this.canvasEl = canvasEl;
    this.ctx = canvasEl.getContext('2d');

    this.pose = new Pose({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose@0.5/${file}`
    });

    this.pose.setOptions({
      modelComplexity: 1,
      smoothLandmarks: true,
      minDetectionConfidence: 0.5,
      minTrackingConfidence: 0.5
    });

    this.pose.onResults((r) => this._onResults(r));
    await this.pose.initialize();
  }

  async start() {
    this.isRunning = true;
    this.readings = [];
    this.baselineLeft = null;
    this.baselineRight = null;
    this.armsDetected = false;
    this.driftResult = 'normal';

    this.camera = new Camera(this.videoEl, {
      onFrame: async () => {
        if (this.isRunning) await this.pose.send({ image: this.videoEl });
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

    if (results.poseLandmarks) {
      const lm = results.poseLandmarks;
      this._drawSkeleton(lm);
      this._analyzeArms(lm);
    } else {
      // No pose detected
      if (this.onUpdate) {
        this.onUpdate({ status: 'no_pose', message: 'ไม่พบร่างกาย — ถอยออกให้เห็นตัว' });
      }
    }
    ctx.restore();
  }

  _drawSkeleton(lm) {
    const { ctx, canvasEl } = this;
    const w = canvasEl.width, h = canvasEl.height;

    // Arm connections
    const armConnections = [
      [this.LM.LEFT_SHOULDER, this.LM.LEFT_ELBOW],
      [this.LM.LEFT_ELBOW, this.LM.LEFT_WRIST],
      [this.LM.RIGHT_SHOULDER, this.LM.RIGHT_ELBOW],
      [this.LM.RIGHT_ELBOW, this.LM.RIGHT_WRIST],
      [this.LM.LEFT_SHOULDER, this.LM.RIGHT_SHOULDER],
      [this.LM.LEFT_SHOULDER, this.LM.LEFT_HIP],
      [this.LM.RIGHT_SHOULDER, this.LM.RIGHT_HIP],
    ];

    // Determine arm status colors
    const leftColor = this._getArmColor('left', lm);
    const rightColor = this._getArmColor('right', lm);

    // Draw connections
    armConnections.forEach(([a, b]) => {
      const p1 = lm[a], p2 = lm[b];
      if (p1.visibility < 0.5 || p2.visibility < 0.5) return;

      // Choose color based on which arm
      let color = 'rgba(108,99,255,0.6)';
      if ((a === this.LM.LEFT_SHOULDER || a === this.LM.LEFT_ELBOW || a === this.LM.LEFT_WRIST) &&
          (b === this.LM.LEFT_SHOULDER || b === this.LM.LEFT_ELBOW || b === this.LM.LEFT_WRIST)) {
        color = leftColor;
      }
      if ((a === this.LM.RIGHT_SHOULDER || a === this.LM.RIGHT_ELBOW || a === this.LM.RIGHT_WRIST) &&
          (b === this.LM.RIGHT_SHOULDER || b === this.LM.RIGHT_ELBOW || b === this.LM.RIGHT_WRIST)) {
        color = rightColor;
      }

      ctx.beginPath();
      ctx.moveTo(p1.x * w, p1.y * h);
      ctx.lineTo(p2.x * w, p2.y * h);
      ctx.strokeStyle = color;
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.stroke();
    });

    // Draw key joints
    const joints = [
      { idx: this.LM.LEFT_SHOULDER, color: '#6C63FF', size: 7 },
      { idx: this.LM.RIGHT_SHOULDER, color: '#6C63FF', size: 7 },
      { idx: this.LM.LEFT_ELBOW, color: leftColor, size: 6 },
      { idx: this.LM.RIGHT_ELBOW, color: rightColor, size: 6 },
      { idx: this.LM.LEFT_WRIST, color: leftColor, size: 8 },
      { idx: this.LM.RIGHT_WRIST, color: rightColor, size: 8 },
    ];

    joints.forEach(({ idx, color, size }) => {
      const p = lm[idx];
      if (p.visibility < 0.5) return;
      // Glow
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, size + 4, 0, Math.PI * 2);
      ctx.fillStyle = color.replace(')', ',0.3)').replace('rgb', 'rgba');
      ctx.fill();
      // Solid
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, size, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.stroke();
    });

    // Draw horizontal guide lines at shoulder level
    const lShoulder = lm[this.LM.LEFT_SHOULDER];
    const rShoulder = lm[this.LM.RIGHT_SHOULDER];
    if (lShoulder.visibility > 0.5 && rShoulder.visibility > 0.5) {
      const shoulderY = ((lShoulder.y + rShoulder.y) / 2) * h;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(0, shoulderY);
      ctx.lineTo(w, shoulderY);
      ctx.strokeStyle = 'rgba(108,99,255,0.3)';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);

      // Label
      ctx.font = '600 13px "Noto Sans Thai", sans-serif';
      ctx.fillStyle = 'rgba(108,99,255,0.7)';
      ctx.fillText('ระดับไหล่', 8, shoulderY - 8);
    }
  }

  _getArmColor(side, lm) {
    const shoulderIdx = side === 'left' ? this.LM.LEFT_SHOULDER : this.LM.RIGHT_SHOULDER;
    const wristIdx = side === 'left' ? this.LM.LEFT_WRIST : this.LM.RIGHT_WRIST;
    const shoulder = lm[shoulderIdx];
    const wrist = lm[wristIdx];

    if (shoulder.visibility < 0.5 || wrist.visibility < 0.5) return 'rgba(148,163,184,0.5)';

    const diff = wrist.y - shoulder.y; // positive = wrist below shoulder

    if (diff < this.RAISE_THRESHOLD) {
      return '#00E5A0'; // Green — arm is raised
    } else if (diff < this.RAISE_THRESHOLD + this.DRIFT_THRESHOLD) {
      return '#FFB547'; // Yellow — arm starting to drift
    } else {
      return '#FF4D6A'; // Red — arm is down/dropped
    }
  }

  _analyzeArms(lm) {
    const lShoulder = lm[this.LM.LEFT_SHOULDER];
    const rShoulder = lm[this.LM.RIGHT_SHOULDER];
    const lWrist = lm[this.LM.LEFT_WRIST];
    const rWrist = lm[this.LM.RIGHT_WRIST];

    // Check visibility
    if (lShoulder.visibility < 0.5 || rShoulder.visibility < 0.5 ||
        lWrist.visibility < 0.5 || rWrist.visibility < 0.5) {
      if (this.onUpdate) {
        this.onUpdate({ status: 'partial', message: 'หันหน้าเข้ากล้อง ให้เห็นแขนทั้ง 2 ข้าง' });
      }
      return;
    }

    const leftDiff = lWrist.y - lShoulder.y;
    const rightDiff = rWrist.y - rShoulder.y;
    const leftRaised = leftDiff < this.RAISE_THRESHOLD;
    const rightRaised = rightDiff < this.RAISE_THRESHOLD;

    // Record reading
    this.readings.push({
      leftY: lWrist.y, rightY: rWrist.y,
      leftDiff, rightDiff,
      leftRaised, rightRaised,
      timestamp: Date.now()
    });

    // Set baseline when arms first both raised
    if (!this.armsDetected && leftRaised && rightRaised) {
      this.armsDetected = true;
      this.baselineLeft = lWrist.y;
      this.baselineRight = rWrist.y;
    }

    // Detect drift from baseline
    if (this.armsDetected && this.baselineLeft !== null) {
      const leftDrift = lWrist.y - this.baselineLeft;
      const rightDrift = rWrist.y - this.baselineRight;
      const leftDropped = leftDrift > this.DRIFT_THRESHOLD;
      const rightDropped = rightDrift > this.DRIFT_THRESHOLD;

      if (leftDropped && rightDropped) this.driftResult = 'both';
      else if (leftDropped) this.driftResult = 'left';
      else if (rightDropped) this.driftResult = 'right';
      else this.driftResult = 'normal';
    }

    // Callback with status
    let status, message;
    if (leftRaised && rightRaised) {
      status = 'arms_up';
      message = '✅ แขนทั้ง 2 ข้างยกอยู่ — ค้างไว้!';
    } else if (!leftRaised && !rightRaised) {
      status = 'arms_down';
      message = '⬆️ ยกแขนทั้ง 2 ข้างขึ้นระดับไหล่';
    } else if (!leftRaised) {
      status = 'left_down';
      message = '⚠️ แขนซ้ายตก — พยายามยกค้างไว้';
    } else {
      status = 'right_down';
      message = '⚠️ แขนขวาตก — พยายามยกค้างไว้';
    }

    if (this.onUpdate) {
      this.onUpdate({ status, message, leftRaised, rightRaised, driftResult: this.driftResult });
    }
  }

  getResult() {
    if (this.readings.length < 5) return 'normal';
    return this.driftResult;
  }

  getScore() {
    // Calculate arm stability score 0-100
    if (this.readings.length < 5) return 100;

    const recent = this.readings.slice(-30);
    let stableFrames = 0;
    recent.forEach(r => {
      if (r.leftRaised && r.rightRaised) stableFrames++;
    });

    return Math.round((stableFrames / recent.length) * 100);
  }
}
