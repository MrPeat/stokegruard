/* ===== StrokeGuard — Scoring Engine & Personal Baseline ===== */
class ScoringEngine {
  constructor(db) {
    this.db = db;
    this.weights = { face: 0.30, arm: 0.15, speech: 0.25, health: 0.20, heat: 0.10 };
  }

  mean(arr) { return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0; }
  std(arr) {
    if (arr.length < 2) return 0;
    const m = this.mean(arr);
    return Math.sqrt(arr.reduce((s, v) => s + (v - m) ** 2, 0) / arr.length);
  }

  async getBaseline() {
    return await this.db.get('baseline', 1) || {
      id: 1, faceReadings: [], speechReadings: [],
      faceAvg: null, faceStd: null, speechAvg: null, speechStd: null,
      dayCount: 0, isReady: false, updatedAt: null
    };
  }

  async updateBaseline(faceScore, speechScore) {
    const b = await this.getBaseline();
    b.faceReadings.push(faceScore);
    b.speechReadings.push(speechScore);
    b.dayCount = b.faceReadings.length;
    if (b.dayCount >= 7) b.isReady = true;
    const rf = b.faceReadings.slice(-7), rs = b.speechReadings.slice(-7);
    b.faceAvg = this.mean(rf); b.faceStd = this.std(rf);
    b.speechAvg = this.mean(rs); b.speechStd = this.std(rs);
    b.updatedAt = Date.now();
    await this.db.put('baseline', b);
    return b;
  }

  calcArmScore(result) {
    if (result === 'normal') return 100;
    if (result === 'left' || result === 'right') return 25;
    if (result === 'both') return 5;
    return 100;
  }

  calcHealthScore(data) {
    let s = 100;
    const sl = data.sleepHours || 7;
    if (sl < 5) s -= 20; else if (sl < 6) s -= 15; else if (sl < 7) s -= 5;
    s -= ((data.stressLevel || 1) - 1) * 5;
    if (!data.exercised) s -= 5;
    if ((data.waterIntake || 8) < 4) s -= 10; else if (data.waterIntake < 6) s -= 5;
    // Blood pressure (optional)
    if (data.bpSystolic && data.bpDiastolic) {
      const sys = data.bpSystolic, dia = data.bpDiastolic;
      if (sys >= 180 || dia >= 120) s -= 40;
      else if (sys >= 140 || dia >= 90) s -= 25;
      else if (sys >= 130 || dia >= 85) s -= 15;
      else if (sys >= 120) s -= 5;
    }
    // Warning symptoms
    const sym = data.symptoms || [];
    if (sym.includes('numbness')) s -= 20;
    if (sym.includes('confusion')) s -= 20;
    if (sym.includes('headache')) s -= 15;
    if (sym.includes('dizzy')) s -= 15;
    if (sym.includes('vision')) s -= 15;
    // Profile risk factors
    const p = data.profile || {};
    if (p.hasHypertension) s -= 10;
    if (p.hasDiabetes) s -= 10;
    if (p.hasHeartDisease) s -= 15;
    if (p.smokes) s -= 10;
    if (p.age > 60) s -= 10; else if (p.age > 50) s -= 5;
    return Math.max(0, Math.min(100, s));
  }

  async calcDeviationScore(currentVal, baselineAvg, baselineStd) {
    if (baselineAvg === null) return currentVal;
    const diff = Math.abs(currentVal - baselineAvg);
    const threshold = Math.max(baselineStd * 2, 5);
    const deviation = Math.min(diff / threshold, 1);
    return Math.max(0, currentVal - deviation * 30);
  }

  async calculateOverall(faceScore, speechScore, healthData, heatRisk, armResult) {
    const baseline = await this.getBaseline();
    let adjFace = faceScore, adjSpeech = speechScore;
    if (baseline.isReady) {
      adjFace = await this.calcDeviationScore(faceScore, baseline.faceAvg, baseline.faceStd);
      adjSpeech = await this.calcDeviationScore(speechScore, baseline.speechAvg, baseline.speechStd);
    }
    const armScore = this.calcArmScore(armResult);
    const healthScore = this.calcHealthScore(healthData);
    const heatScore = Math.max(0, 100 - heatRisk);
    const overall = Math.round(
      adjFace * this.weights.face +
      armScore * this.weights.arm +
      adjSpeech * this.weights.speech +
      healthScore * this.weights.health +
      heatScore * this.weights.heat
    );
    await this.updateBaseline(faceScore, speechScore);
    return {
      overall: Math.max(0, Math.min(100, overall)),
      breakdown: { face: Math.round(adjFace), arm: Math.round(armScore), speech: Math.round(adjSpeech), health: Math.round(healthScore), heat: Math.round(heatScore) },
      riskLevel: this.getRiskLevel(overall),
      baseline: { isReady: baseline.isReady, dayCount: baseline.dayCount + 1 }
    };
  }

  getRiskLevel(score) {
    if (score >= 80) return { level: 'safe', label: 'ปกติ', color: '#10B981', icon: '✅', advice: 'สุขภาพดี! ทำต่อไปนะครับ' };
    if (score >= 60) return { level: 'caution', label: 'ควรระวัง', color: '#F59E0B', icon: '⚠️', advice: 'พักผ่อนให้เพียงพอ ดื่มน้ำมากๆ และสังเกตอาการ' };
    if (score >= 40) return { level: 'warning', label: 'เสี่ยง', color: '#F97316', icon: '🔶', advice: 'ควรพบแพทย์เพื่อตรวจเพิ่มเติมโดยเร็ว' };
    return { level: 'danger', label: 'อันตราย', color: '#EF4444', icon: '🚨', advice: 'โทร 1669 หรือไปห้องฉุกเฉินทันที!' };
  }
}
