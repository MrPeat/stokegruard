/* ===== StrokeGuard — Main App (Dark Glassmorphism) ===== */
class App {
  constructor() {
    this.db = new StrokeGuardDB();
    this.scoring = null;
    this.heat = new HeatAlert();
    this.face = new FaceAnalysis();
    this.arm = new ArmAnalysis();
    this.speech = new SpeechAnalysis();
    this.profile = null;
    this.currentPage = '';
    this.checkData = {};
    this.exercised = false;
    this.armResult = 'normal';
    this.chart = null;
    this.faceTimer = null;
    this.armTimer = null;
  }

  async init() {
    await this.db.init();
    this.scoring = new ScoringEngine(this.db);
    this.profile = await this.db.get('profile', 1);


    ['cSleep', 'cStress', 'cWater'].forEach(id => {
      const el = document.getElementById(id);
      if (!el) return;
      el.addEventListener('input', () => {
        const suffix = id === 'cSleep' ? ' ชม.' : id === 'cWater' ? ' แก้ว' : '';
        document.getElementById(id + 'Val').textContent = el.value + suffix;
      });
    });

    // Event delegation for all toggle chips (symptoms, conditions, arm results)
    document.body.addEventListener('click', (e) => {
      const chip = e.target.closest('.toggle-chip[data-key]') || e.target.closest('.toggle-chip[data-symptom]');
      if (chip) {
        chip.classList.toggle('active');
      }
    });

    if (this.profile) {
      this.showPage('page-dashboard');
      document.getElementById('bottomNav').classList.remove('hidden');
      this.loadDashboard();
    } else {
      this.showPage('page-welcome');
    }

    setTimeout(() => document.getElementById('loadingScreen').classList.add('hide'), 700);
  }

  showPage(id) {
    document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
    document.getElementById(id)?.classList.add('active');
    this.currentPage = id;
    const nav = document.getElementById('bottomNav');
    const hide = ['page-welcome', 'page-profile', 'page-check', 'page-results'].includes(id);
    nav.classList.toggle('hidden', hide);
    if (id === 'page-heat') this.loadHeatPage();
    if (id === 'page-history') this.loadHistory(7);
    if (id === 'page-settings') this.loadSettings();
    if (id === 'page-dashboard') this.loadDashboard();
    window.scrollTo(0, 0);
  }

  navTo(id, btn) {
    document.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'));
    if (btn) btn.classList.add('active');
    if (id === 'page-check') return;
    this.showPage(id);
  }

  toast(msg, icon = '✅') {
    const t = document.getElementById('toast');
    document.getElementById('toastIcon').textContent = icon;
    document.getElementById('toastMsg').textContent = msg;
    t.classList.add('show');
    setTimeout(() => t.classList.remove('show'), 3000);
  }

  async saveProfile() {
    // --- Validation ---
    const fields = [
      { id: 'pName', label: 'ชื่อเล่น' },
      { id: 'pAge', label: 'อายุ' },
      { id: 'pWeight', label: 'น้ำหนัก' },
      { id: 'pHeight', label: 'ส่วนสูง' }
    ];
    let hasError = false;
    const missingLabels = [];

    fields.forEach(f => {
      const el = document.getElementById(f.id);
      const val = el.value.trim();
      // Remove previous error state
      el.classList.remove('form-input-error');
      if (!val) {
        hasError = true;
        missingLabels.push(f.label);
        el.classList.add('form-input-error');
        // Remove error style on next input
        el.addEventListener('input', function handler() {
          el.classList.remove('form-input-error');
          el.removeEventListener('input', handler);
        });
      }
    });

    if (hasError) {
      this.toast(`กรุณากรอก: ${missingLabels.join(', ')}`, '⚠️');
      return;
    }

    // --- Save ---
    const cond = {};
    document.querySelectorAll('.toggle-chip[data-key]').forEach(c => {
      cond[c.dataset.key] = c.classList.contains('active');
    });
    this.profile = {
      id: 1,
      name: document.getElementById('pName').value.trim(),
      age: parseInt(document.getElementById('pAge').value),
      gender: document.getElementById('pGender').value,
      weight: parseFloat(document.getElementById('pWeight').value),
      height: parseFloat(document.getElementById('pHeight').value),
      ...cond, createdAt: Date.now()
    };
    await this.db.put('profile', this.profile);
    document.getElementById('bottomNav').classList.remove('hidden');
    this.showPage('page-dashboard');
    this.loadDashboard();
    this.toast('บันทึกโปรไฟล์เรียบร้อย');
  }

  async loadDashboard() {
    const d = new Date();
    document.getElementById('dashDate').textContent =
      d.toLocaleDateString('th-TH', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

    const today = await this.db.getTodayCheck();
    if (today) {
      this.animateGauge('dashGaugeFill', today.overall, today.riskLevel.color);
      document.getElementById('dashScore').textContent = today.overall;
      document.getElementById('dashRisk').textContent = today.riskLevel.label;
      document.getElementById('btnStartCheck').innerHTML = '<span class="material-symbols-rounded">refresh</span>ตรวจอีกครั้ง';
    } else {
      document.getElementById('dashScore').textContent = '—';
      document.getElementById('dashRisk').textContent = 'ยังไม่ได้ตรวจวันนี้';
      document.getElementById('btnStartCheck').innerHTML = '<span class="material-symbols-rounded">stethoscope</span>ตรวจสุขภาพวันนี้';
      document.getElementById('dashGaugeFill').style.strokeDashoffset = '326.73';
    }

    const b = await this.scoring.getBaseline();
    const pct = Math.min(100, (b.dayCount / 7) * 100);
    document.getElementById('baselineProgress').style.width = pct + '%';
    document.getElementById('baselineBadge').textContent = b.isReady ? '✅ พร้อมแล้ว' : `วันที่ ${b.dayCount}/7`;
    document.getElementById('baselineStatus').textContent = b.isReady
      ? 'ระบบเรียนรู้ค่าปกติของคุณเรียบร้อยแล้ว'
      : `กำลังสะสมข้อมูล ต้องการอีก ${7 - b.dayCount} วัน`;
    this.loadWeather();
  }

   async loadWeather() {
    try {
      const r = await this.heat.getFullReport(this.profile);
      document.getElementById('wxTemp').textContent = r.weather.temp + '°';
      document.getElementById('wxDesc').textContent = (r.weather.icon || '') + ' ' + r.weather.desc;
      document.getElementById('wxCity').textContent = '📍 ' + r.weather.city;
      document.getElementById('wxHumid').textContent = r.weather.humidity + '%';
      document.getElementById('wxWind').textContent = r.weather.wind + ' m/s';
      document.getElementById('wxHI').textContent = r.heatIndex + '°';
      const riskEl = document.getElementById('wxRisk');
      riskEl.textContent = r.riskLevel.label;
      const cls = r.riskLevel.level === 'safe' ? 'badge-safe' : r.riskLevel.level === 'caution' ? 'badge-warn' : 'badge-danger';
      riskEl.className = 'badge ' + cls;
      // Show live indicator
      const srcEl = document.getElementById('wxSource');
      if (srcEl) {
        srcEl.textContent = r.weather.source === 'live' ? '🟢 เรียลไทม์' : '🟡 ข้อมูลจำลอง';
        srcEl.style.color = r.weather.source === 'live' ? 'var(--safe)' : 'var(--warn)';
      }
    } catch (e) { console.warn('Weather error:', e); }
  }

  animateGauge(id, score, color) {
    const el = document.getElementById(id);
    const offset = 326.73 - (score / 100) * 326.73;
    el.style.stroke = color;
    el.style.filter = `drop-shadow(0 0 12px ${color}60)`;
    setTimeout(() => { el.style.strokeDashoffset = offset; }, 100);
  }

  startCheck() {
    this.checkData = {};
    this.exercised = false;
    this.armResult = 'normal';
    if (this.armTimer) { clearInterval(this.armTimer); this.armTimer = null; }
    this.face.readings = [];
    this.face.lastResult = null;
    this.showCheckStep(1);
    this.showPage('page-check');
  }

  cancelCheck() { this.face.stop(); this.arm.stop(); if (this.armTimer) { clearInterval(this.armTimer); this.armTimer = null; } this.showPage('page-dashboard'); }

  showCheckStep(step) {
    [1, 2, 3, 4].forEach(i => {
      const el = document.getElementById('checkStep' + i);
      if (el) el.style.display = i === step ? 'block' : 'none';
      const dot = document.getElementById('s' + i);
      if (dot) dot.className = 'step-dot' + (i === step ? ' active' : i < step ? ' done' : '');
    });
  }

  setExercise(val) {
    this.exercised = val;
    document.getElementById('cExYes').classList.toggle('active', val);
    document.getElementById('cExNo').classList.toggle('active', !val);
  }

  async checkStep(step) {
    if (step === 2) {
      // Collect health data, then go to face scan
      const symptoms = [];
      document.querySelectorAll('#symptoms .toggle-chip.active').forEach(c => {
        if (c.dataset.symptom) symptoms.push(c.dataset.symptom);
      });
      const bpSys = parseInt(document.getElementById('cBPSys').value) || null;
      const bpDia = parseInt(document.getElementById('cBPDia').value) || null;
      this.checkData.health = {
        sleepHours: parseFloat(document.getElementById('cSleep').value),
        stressLevel: parseInt(document.getElementById('cStress').value),
        waterIntake: parseInt(document.getElementById('cWater').value),
        exercised: this.exercised, profile: this.profile,
        symptoms: symptoms,
        bpSystolic: bpSys, bpDiastolic: bpDia
      };
      this.showCheckStep(2);
      await this.startFace();
    } else if (step === 3) {
      // Face done → go to Arm Test
      this.face.stop();
      clearInterval(this.faceTimer);
      this.checkData.faceScore = this.face.getAverageScore();
      this.armResult = 'normal';
      this.showCheckStep(3);
      // Reset arm test UI
      document.getElementById('armTimerNum').textContent = '10';
      document.getElementById('armTimerFill').style.strokeDashoffset = '0';
      document.getElementById('armTimerOverlay').style.display = 'none';
      document.getElementById('armCameraMsg').textContent = 'เตรียมตัว...';
      document.getElementById('armHint').textContent = 'กดปุ่มด้านล่างเพื่อเปิดกล้อง';
      document.getElementById('armResultArea').style.display = 'none';
      document.getElementById('armScoreLive').textContent = '—';
      document.getElementById('armLeftDot').className = 'arm-status-dot';
      document.getElementById('armRightDot').className = 'arm-status-dot';
      document.getElementById('armLeftLabel').textContent = '—';
      document.getElementById('armRightLabel').textContent = '—';
      document.getElementById('btnArmStart').style.display = '';
      document.getElementById('btnArmNext').style.display = 'none';
    } else if (step === 4) {
      // Arm done → go to Speech Test
      this.arm.stop();
      this.checkData.armResult = this.armResult;
      this.showCheckStep(4);
      const phrase = this.speech.getRandomPhrase();
      document.getElementById('speechTarget').textContent = '📝 ' + phrase.text;
      this.checkData.targetPhrase = phrase.text;
      document.getElementById('speechLive').textContent = 'กดปุ่มด้านล่างแล้วเริ่มพูด';
      document.getElementById('btnSpeechStart').style.display = '';
      document.getElementById('btnSpeechNext').style.display = 'none';
    }
  }

  async startArmTest() {
    const timerNum = document.getElementById('armTimerNum');
    const timerFill = document.getElementById('armTimerFill');
    const hint = document.getElementById('armHint');
    const btnStart = document.getElementById('btnArmStart');
    const cameraMsg = document.getElementById('armCameraMsg');
    const scoreLive = document.getElementById('armScoreLive');
    const leftDot = document.getElementById('armLeftDot');
    const rightDot = document.getElementById('armRightDot');
    const leftLabel = document.getElementById('armLeftLabel');
    const rightLabel = document.getElementById('armRightLabel');

    btnStart.style.display = 'none';
    hint.textContent = '📷 กำลังเปิดกล้อง...';
    cameraMsg.textContent = 'กำลังโหลด Pose Detection...';

    // Set up pose update callback
    this.arm.onUpdate = (data) => {
      // Update arm status indicators
      if (data.leftRaised !== undefined) {
        leftDot.className = 'arm-status-dot ' + (data.leftRaised ? 'up' : 'down');
        leftLabel.textContent = data.leftRaised ? 'ยกอยู่' : 'ตก';
        leftLabel.style.color = data.leftRaised ? 'var(--safe)' : 'var(--danger)';
      }
      if (data.rightRaised !== undefined) {
        rightDot.className = 'arm-status-dot ' + (data.rightRaised ? 'up' : 'down');
        rightLabel.textContent = data.rightRaised ? 'ยกอยู่' : 'ตก';
        rightLabel.style.color = data.rightRaised ? 'var(--safe)' : 'var(--danger)';
      }
      // Update camera message with hint
      cameraMsg.textContent = data.message || '';
      // Update live stability score
      const score = this.arm.getScore();
      if (this.arm.readings.length > 3) {
        scoreLive.textContent = score + '/100';
      }
    };

    try {
      await this.arm.init(document.getElementById('armVideo'), document.getElementById('armCanvas'));
      await this.arm.start();
      hint.textContent = '💪 ยกแขนทั้ง 2 ข้างขึ้นระดับไหล่!';
      cameraMsg.textContent = '⬆️ ยกแขนทั้ง 2 ข้างขึ้น';

      // Wait 2 seconds for user to get ready, then start timer
      setTimeout(() => this._startArmCountdown(), 2000);
    } catch (e) {
      console.warn('Arm camera error:', e);
      hint.textContent = '⚠️ ไม่สามารถเปิดกล้องได้ — ใช้วิธีสังเกตเอง';
      cameraMsg.textContent = '⚠️ ไม่พบกล้อง';
      // Fallback: start timer without camera
      this._startArmCountdown();
    }
  }

  _startArmCountdown() {
    const timerNum = document.getElementById('armTimerNum');
    const timerFill = document.getElementById('armTimerFill');
    const hint = document.getElementById('armHint');
    const timerOverlay = document.getElementById('armTimerOverlay');
    timerOverlay.style.display = 'block';
    let remaining = 10;
    timerNum.textContent = remaining;
    timerFill.style.strokeDashoffset = '0';
    hint.textContent = '💪 ค้างไว้! กำลังวิเคราะห์...';
    const circumference = 326.73;

    this.armTimer = setInterval(() => {
      remaining--;
      timerNum.textContent = remaining;
      const offset = circumference * (1 - remaining / 10);
      timerFill.style.strokeDashoffset = offset;
      if (remaining <= 3 && remaining > 0) {
        hint.textContent = `⏳ อีก ${remaining} วินาที...`;
      }
      if (remaining <= 0) {
        clearInterval(this.armTimer);
        timerNum.textContent = '✓';

        // Get auto-detected result
        const autoResult = this.arm.getResult();
        this.armResult = autoResult;
        const resultLabels = {
          normal: '✅ ไม่มีแขนตก — ปกติ',
          left: '⚠️ แขนซ้ายตก',
          right: '⚠️ แขนขวาตก',
          both: '🚨 แขนทั้งสองข้างตก'
        };
        document.getElementById('armAutoResult').textContent = resultLabels[autoResult] || resultLabels.normal;
        hint.textContent = '✅ วิเคราะห์เสร็จแล้ว!';
        document.getElementById('armResultArea').style.display = 'block';

        // Auto-select the detected result chip
        document.querySelectorAll('#armResultArea .toggle-chip').forEach(c => c.classList.remove('active'));
        const chips = document.querySelectorAll('#armResultArea .toggle-chip');
        const chipIdx = { normal: 0, left: 1, right: 2, both: 3 };
        if (chips[chipIdx[autoResult]]) chips[chipIdx[autoResult]].classList.add('active');

        // Show next button
        document.getElementById('btnArmNext').style.display = '';
      }
    }, 1000);
  }

  setArmResult(result) {
    this.armResult = result;
    // Highlight selected chip
    document.querySelectorAll('#armResultArea .toggle-chip').forEach(c => c.classList.remove('active'));
    if (event && event.target) event.target.classList.add('active');
    // Show next button
    document.getElementById('btnArmNext').style.display = '';
  }

  async startFace() {
    const hint = document.getElementById('faceHint');
    const scoreEl = document.getElementById('faceScoreLive');
    const btn = document.getElementById('btnFaceNext');
    hint.textContent = 'กำลังเปิดกล้อง...';
    btn.disabled = true;
    btn.textContent = 'กำลังวิเคราะห์...';
    try {
      await this.face.init(document.getElementById('faceVideo'), document.getElementById('faceCanvas'));
      await this.face.start();
      hint.textContent = '😊 ยิ้มให้กล้อง!';
      let cd = 5;
      this.faceTimer = setInterval(() => {
        const s = this.face.getAverageScore();
        scoreEl.textContent = s > 0 ? s + '/100' : '—';
        cd--;
        if (cd <= 0 && this.face.readings.length >= 10) {
          clearInterval(this.faceTimer);
          btn.disabled = false;
          btn.textContent = 'ถัดไป — ทดสอบแขน →';
          hint.textContent = '✅ วิเคราะห์เสร็จแล้ว';
        } else {
          hint.textContent = `😊 ค้างไว้... (${Math.max(0, cd)} วินาที)`;
        }
      }, 1000);
    } catch (e) {
      hint.textContent = '⚠️ ใช้ค่าจำลอง (ไม่พบกล้อง)';
      scoreEl.textContent = '85/100';
      this.face.readings = [85, 87, 84, 86, 85];
      btn.disabled = false;
      btn.textContent = 'ถัดไป — ทดสอบแขน →';
    }
  }

  async startSpeech() {
    const live = document.getElementById('speechLive');
    const score = document.getElementById('speechScoreLive');
    const dot = document.getElementById('recDot');
    dot.style.display = 'inline-block';
    live.textContent = 'กำลังฟัง...';
    document.getElementById('btnSpeechStart').style.display = 'none';
    this.speech.onInterim = (t) => { live.textContent = t || 'กำลังฟัง...'; };
    const result = await this.speech.startListening(this.checkData.targetPhrase);
    dot.style.display = 'none';
    live.textContent = result.transcript || 'ไม่ได้ยินเสียง';
    score.textContent = result.overall + '/100';
    this.checkData.speechResult = result;
    document.getElementById('btnSpeechNext').style.display = '';
  }

  async finishCheck() {
    let heatRisk = 10;
    try {
      const hr = await this.heat.getFullReport(this.profile);
      heatRisk = hr.personalRisk;
      this.checkData.heatReport = hr;
    } catch (e) {}
    const fs = this.checkData.faceScore || 80;
    const ss = this.checkData.speechResult?.overall || 75;
    const ar = this.checkData.armResult || 'normal';
    const result = await this.scoring.calculateOverall(fs, ss, this.checkData.health, heatRisk, ar);
    await this.db.put('dailyChecks', {
      date: new Date().toISOString().split('T')[0], timestamp: Date.now(),
      overall: result.overall, breakdown: result.breakdown, riskLevel: result.riskLevel,
      baseline: result.baseline, healthData: this.checkData.health,
      speechData: this.checkData.speechResult, faceScore: fs, heatRisk, armResult: ar
    });
    this.showResults(result);
  }

  showResults(r) {
    this.showPage('page-results');
    document.getElementById('resDate').textContent =
      new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'long', year: 'numeric' });
    setTimeout(() => {
      this.animateGauge('resGaugeFill', r.overall, r.riskLevel.color);
      this.animateNum('resScore', r.overall);
    }, 300);
    document.getElementById('resLabel').textContent = r.riskLevel.label;
    const badge = document.getElementById('resBadge');
    badge.textContent = r.riskLevel.icon + ' ' + r.riskLevel.label;
    const bc = r.riskLevel.level === 'safe' ? 'badge-safe' : r.riskLevel.level === 'caution' ? 'badge-warn' : 'badge-danger';
    badge.className = 'badge ' + bc;
    const b = r.breakdown;
    setTimeout(() => {
      this.setBar('resFace', b.face, 'resFaceS');
      this.setBar('resArm', b.arm, 'resArmS');
      this.setBar('resSpeech', b.speech, 'resSpeechS');
      this.setBar('resHealth', b.health, 'resHealthS');
      this.setBar('resHeat', b.heat, 'resHeatS');
    }, 500);
    let advice = r.riskLevel.advice;
    if (b.face < 60) advice += '<br><br>⚠️ ค่าความสมมาตรใบหน้าต่ำ — สังเกตอาการปากเบี้ยว ตาปิดไม่สนิท';
    if (b.speech < 60) advice += '<br><br>⚠️ ค่าเสียงพูดต่ำ — สังเกตอาการพูดไม่ชัด พูดตะกุกตะกัก';
    if (b.heat < 40) advice += '<br><br>🌡️ ระวัง Heat Stroke — อยู่ในร่ม ดื่มน้ำ หลีกเลี่ยงแดดจัด';
    document.getElementById('resAdviceText').innerHTML = advice;
    document.getElementById('resBaselineText').textContent = r.baseline.isReady
      ? '✅ ระบบเปรียบเทียบกับค่าปกติของคุณแล้ว'
      : `📊 สะสมข้อมูลวันที่ ${r.baseline.dayCount}/7 — ต้องการอีก ${7 - r.baseline.dayCount} วัน`;
  }

  setBar(barId, val, numId) {
    document.getElementById(barId).style.width = val + '%';
    document.getElementById(numId).textContent = val;
  }

  animateNum(id, target) {
    const el = document.getElementById(id);
    let cur = 0;
    const dur = 1200;
    const start = performance.now();
    const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    const tick = (now) => {
      const p = Math.min((now - start) / dur, 1);
      cur = Math.round(ease(p) * target);
      el.textContent = cur;
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  async loadHistory(days, tab) {
    if (tab) { document.querySelectorAll('.tab').forEach(t => t.classList.remove('active')); tab.classList.add('active'); }
    const checks = await this.db.getRecentChecks(days);
    const noH = document.getElementById('noHistory');
    const list = document.getElementById('historyList');
    if (!checks.length) { noH.style.display = 'block'; list.innerHTML = ''; this.destroyChart(); return; }
    noH.style.display = 'none';
    this.renderChart(checks);
    list.innerHTML = checks.slice().reverse().map(c => `
      <div class="card" style="display:flex;align-items:center;gap:14px">
        <div style="width:48px;height:48px;border-radius:14px;display:flex;align-items:center;justify-content:center;font-size:1.4rem;background:${c.riskLevel.color}18">${c.riskLevel.icon}</div>
        <div style="flex:1">
          <p style="font-size:.95rem;font-weight:700;color:var(--text)">${new Date(c.timestamp).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}</p>
          <p style="font-size:.82rem;color:var(--text4)">ใบหน้า ${c.breakdown.face} • เสียง ${c.breakdown.speech} • สุขภาพ ${c.breakdown.health}</p>
        </div>
        <div style="text-align:right">
          <p style="font-size:1.5rem;font-weight:900;color:${c.riskLevel.color}">${c.overall}</p>
          <p style="font-size:.8rem;font-weight:700;color:${c.riskLevel.color}">${c.riskLevel.label}</p>
        </div>
      </div>`).join('');
  }

  renderChart(checks) {
    this.destroyChart();
    const ctx = document.getElementById('historyChart').getContext('2d');
    this.chart = new Chart(ctx, {
      type: 'line',
      data: {
        labels: checks.map(c => new Date(c.timestamp).toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })),
        datasets: [
          { label: 'คะแนนรวม', data: checks.map(c => c.overall), borderColor: '#6C63FF', backgroundColor: 'rgba(108,99,255,0.08)', fill: true, tension: 0.4, pointRadius: 5, pointBackgroundColor: '#6C63FF', borderWidth: 3 },
          { label: 'ใบหน้า', data: checks.map(c => c.breakdown.face), borderColor: '#00D4FF', borderDash: [6, 4], tension: 0.4, pointRadius: 3, borderWidth: 2 },
          { label: 'เสียงพูด', data: checks.map(c => c.breakdown.speech), borderColor: '#FF6B9D', borderDash: [6, 4], tension: 0.4, pointRadius: 3, borderWidth: 2 }
        ]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        scales: {
          y: { min: 0, max: 100, grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { color: '#94A3B8', font: { size: 12, weight: '600' } } },
          x: { grid: { display: false }, ticks: { color: '#94A3B8', font: { size: 11 } } }
        },
        plugins: { legend: { labels: { color: '#CBD5E1', font: { size: 12, weight: '600' } } } }
      }
    });
  }

  destroyChart() { if (this.chart) { this.chart.destroy(); this.chart = null; } }

  async loadHeatPage() {
    try {
      const r = await this.heat.getFullReport(this.profile);
      document.getElementById('heatCity').textContent = '📍 ' + r.weather.city;
      document.getElementById('heatTemp').textContent = r.weather.temp + '°C';
      document.getElementById('heatDesc').textContent = r.weather.desc;
      document.getElementById('heatHumid').textContent = r.weather.humidity + '%';
      document.getElementById('heatWind').textContent = r.weather.wind + ' m/s';
      document.getElementById('heatFeels').textContent = r.weather.feelsLike + '°C';
      document.getElementById('heatHI').textContent = r.heatIndex + '°C';
      document.getElementById('heatPersonalRisk').textContent = r.personalRisk + '%';
      const rb = document.getElementById('heatRiskBadge');
      rb.textContent = r.riskLevel.label;
      const cls = r.riskLevel.level === 'safe' ? 'badge-safe' : r.riskLevel.level === 'caution' ? 'badge-warn' : 'badge-danger';
      rb.className = 'badge ' + cls;
      document.getElementById('heatAdvice').textContent = r.riskLevel.advice;
    } catch (e) { console.warn('Heat error:', e); }
  }

  async loadSettings() {
    if (this.profile) {
      document.getElementById('settingsProfile').textContent =
        `${this.profile.name} • อายุ ${this.profile.age} ปี • ${this.profile.weight} กก.`;
    }
    const checks = await this.db.getAll('dailyChecks');
    const bl = await this.scoring.getBaseline();
    document.getElementById('settingsStats').textContent =
      `ตรวจแล้ว ${checks.length} ครั้ง • Baseline ${bl.isReady ? 'พร้อม' : bl.dayCount + '/7 วัน'}`;
  }

  showResetModal() {
    const modal = document.getElementById('resetModal');
    const input = document.getElementById('resetConfirmInput');
    const btn = document.getElementById('btnConfirmReset');
    input.value = '';
    btn.disabled = true;
    modal.classList.add('show');
    input.focus();
    input.addEventListener('input', function handler() {
      btn.disabled = input.value.trim() !== 'ลบข้อมูล';
    });
  }

  hideResetModal() {
    document.getElementById('resetModal').classList.remove('show');
  }

  async confirmReset() {
    const input = document.getElementById('resetConfirmInput');
    if (input.value.trim() !== 'ลบข้อมูล') return;
    this.hideResetModal();
    await this.db.clearAll();
    this.profile = null;
    this.showPage('page-welcome');
    document.getElementById('bottomNav').classList.add('hidden');
    this.toast('ลบข้อมูลเรียบร้อย', '🗑️');
  }
}

let app;
document.addEventListener('DOMContentLoaded', () => {
  app = new App();
  app.init().catch(e => console.error('Init error:', e));
});
