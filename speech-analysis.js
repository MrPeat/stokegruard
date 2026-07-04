/* ===== StrokeGuard — Speech Analysis with Web Speech API ===== */
class SpeechAnalysis {
  constructor() {
    this.recognition = null;
    this.isListening = false;
    this.transcript = '';
    this.startTime = 0;
    this.wordTimings = [];
    this.onInterim = null;
    this.onDone = null;
    this.supported = 'webkitSpeechRecognition' in window || 'SpeechRecognition' in window;
    // Thai test phrases designed to test articulation
    this.testPhrases = [
      { text: 'วันนี้อากาศร้อนมาก ฉันอยากไปเดินเล่นในสวนสาธารณะ', difficulty: 'easy' },
      { text: 'กรุงเทพมหานคร เป็นเมืองหลวงของประเทศไทย', difficulty: 'medium' },
      { text: 'โรคหลอดเลือดสมอง เป็นภัยเงียบที่ต้องระวัง', difficulty: 'medium' },
      { text: 'รักษาสุขภาพ กินอาหารที่มีประโยชน์ ออกกำลังกายสม่ำเสมอ', difficulty: 'hard' },
      { text: 'ประเทศไทยมีสภาพอากาศร้อนชื้น ต้องดื่มน้ำให้เพียงพอ', difficulty: 'medium' }
    ];
  }

  getRandomPhrase() {
    return this.testPhrases[Math.floor(Math.random() * this.testPhrases.length)];
  }

  async startListening(targetPhrase) {
    if (!this.supported) {
      return this._mockAnalysis(targetPhrase);
    }

    return new Promise((resolve) => {
      const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
      this.recognition = new SpeechRecognition();
      this.recognition.lang = 'th-TH';
      this.recognition.continuous = false;
      this.recognition.interimResults = true;
      this.recognition.maxAlternatives = 1;

      this.transcript = '';
      this.startTime = Date.now();
      this.wordTimings = [];
      this.isListening = true;

      let lastInterim = '';
      this.recognition.onresult = (e) => {
        let interim = '', final = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const t = e.results[i][0].transcript;
          if (e.results[i].isFinal) {
            final += t;
            this.wordTimings.push({ time: Date.now() - this.startTime, text: t });
          } else {
            interim += t;
          }
        }
        if (final) this.transcript += final;
        if (this.onInterim) this.onInterim(this.transcript + interim);
      };

      this.recognition.onend = () => {
        this.isListening = false;
        const duration = (Date.now() - this.startTime) / 1000;
        const result = this._analyze(this.transcript, targetPhrase, duration);
        resolve(result);
        if (this.onDone) this.onDone(result);
      };

      this.recognition.onerror = (e) => {
        this.isListening = false;
        if (e.error === 'no-speech') {
          resolve({ clarity: 0, rate: 0, fluency: 0, overall: 0, transcript: '', match: 0, duration: 0 });
        } else {
          resolve(this._mockAnalysis(targetPhrase));
        }
      };

      this.recognition.start();

      // Auto-stop after 10 seconds
      setTimeout(() => {
        if (this.isListening) {
          this.recognition.stop();
        }
      }, 10000);
    });
  }

  stopListening() {
    if (this.recognition && this.isListening) {
      this.recognition.stop();
    }
  }

  _analyze(transcript, targetPhrase, duration) {
    if (!transcript.trim()) {
      return { clarity: 0, rate: 0, fluency: 0, overall: 0, transcript: '', match: 0, duration };
    }

    // Clarity: compare with target using character-level similarity
    const clarity = this._calcClarity(transcript, targetPhrase);

    // Speech Rate: syllables per second (Thai avg ~4-5 syl/sec)
    const syllables = this._countThaiSyllables(transcript);
    const rawRate = duration > 0 ? syllables / duration : 0;
    const rateScore = Math.max(0, Math.min(100, 100 - Math.abs(rawRate - 4.5) * 20));

    // Fluency: based on timing gaps and word count
    const expectedWords = targetPhrase.replace(/\s+/g, ' ').trim().split(' ').length;
    const spokenLen = transcript.length;
    const targetLen = targetPhrase.length;
    const lengthRatio = Math.min(spokenLen / targetLen, targetLen / spokenLen);
    const fluency = Math.round(lengthRatio * 100);

    const overall = Math.round(clarity * 0.45 + rateScore * 0.25 + fluency * 0.30);

    return {
      clarity: Math.round(clarity),
      rate: Math.round(rateScore),
      fluency: Math.round(fluency),
      overall: Math.max(0, Math.min(100, overall)),
      transcript,
      match: Math.round(clarity),
      duration: Math.round(duration * 10) / 10,
      syllablesPerSec: Math.round(rawRate * 10) / 10
    };
  }

  _calcClarity(spoken, target) {
    const s = spoken.replace(/\s/g, '');
    const t = target.replace(/\s/g, '');
    if (!s || !t) return 0;
    // Longest Common Subsequence ratio
    const m = s.length, n = t.length;
    const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
    for (let i = 1; i <= m; i++)
      for (let j = 1; j <= n; j++)
        dp[i][j] = s[i - 1] === t[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
    return (dp[m][n] / Math.max(m, n)) * 100;
  }

  _countThaiSyllables(text) {
    // Rough Thai syllable count: count vowel clusters
    const vowels = text.match(/[าิีึืุูเแโใไำัะ็]/g);
    return vowels ? vowels.length : Math.ceil(text.length / 3);
  }

  _mockAnalysis(targetPhrase) {
    // Simulate realistic scores for demo
    const clarity = 70 + Math.round(Math.random() * 25);
    const rate = 65 + Math.round(Math.random() * 30);
    const fluency = 68 + Math.round(Math.random() * 28);
    const overall = Math.round(clarity * 0.45 + rate * 0.25 + fluency * 0.30);
    return {
      clarity, rate, fluency,
      overall: Math.max(0, Math.min(100, overall)),
      transcript: targetPhrase,
      match: clarity, duration: 4.5,
      syllablesPerSec: 4.2,
      isMock: true
    };
  }
}
