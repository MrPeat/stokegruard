/* ===== StrokeGuard — Heat Stroke Alert System (Open-Meteo Live) ===== */
class HeatAlert {
  constructor() {
    this.cache = null;
    this.cacheTime = 0;
    this.cityCache = null;
    this.CACHE_DURATION = 600000; // 10 minutes
  }

  /* ── WMO Weather Code → Thai description ── */
  static WMO_DESCRIPTIONS = {
    0: 'ท้องฟ้าแจ่มใส', 1: 'เกือบแจ่มใส', 2: 'มีเมฆบ้าง', 3: 'เมฆมาก',
    45: 'หมอก', 48: 'หมอกแข็ง',
    51: 'ฝนปรอยเบา', 53: 'ฝนปรอย', 55: 'ฝนปรอยหนัก',
    56: 'ฝนเยือกแข็งเบา', 57: 'ฝนเยือกแข็งหนัก',
    61: 'ฝนเบา', 63: 'ฝนปานกลาง', 65: 'ฝนตกหนัก',
    66: 'ฝนเยือกแข็งเบา', 67: 'ฝนเยือกแข็งหนัก',
    71: 'หิมะเบา', 73: 'หิมะปานกลาง', 75: 'หิมะหนัก',
    77: 'เกล็ดหิมะ',
    80: 'ฝนซู่เบา', 81: 'ฝนซู่ปานกลาง', 82: 'ฝนซู่หนัก',
    85: 'หิมะซู่เบา', 86: 'หิมะซู่หนัก',
    95: 'พายุฝนฟ้าคะนอง', 96: 'พายุฟ้าคะนอง ลูกเห็บเบา', 99: 'พายุฟ้าคะนอง ลูกเห็บหนัก'
  };

  /* ── Get user GPS location ── */
  async getLocation() {
    return new Promise((resolve) => {
      if (!navigator.geolocation) resolve({ lat: 13.7563, lon: 100.5018 });
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude }),
        () => resolve({ lat: 13.7563, lon: 100.5018 }),
        { timeout: 8000, enableHighAccuracy: true }
      );
    });
  }

  /* ── Reverse geocode: lat/lon → city name (Thai) ── */
  async getCityName(lat, lon) {
    // Return cached city if within ~1 km
    if (this.cityCache && Math.abs(this.cityCache.lat - lat) < 0.01 && Math.abs(this.cityCache.lon - lon) < 0.01) {
      return this.cityCache.name;
    }
    try {
      const r = await fetch(`https://nominatim.openstreetmap.org/reverse?lat=${lat}&lon=${lon}&format=json&accept-language=th&zoom=10`, {
        headers: { 'User-Agent': 'StrokeGuard/2.0' }
      });
      if (r.ok) {
        const d = await r.json();
        const city = d.address?.city || d.address?.town || d.address?.county || d.address?.state || d.display_name?.split(',')[0] || 'ไม่ทราบ';
        this.cityCache = { lat, lon, name: city };
        return city;
      }
    } catch (e) { console.warn('Geocoding error:', e); }
    // Fallback: use Open-Meteo timezone
    return 'ตำแหน่งของคุณ';
  }

  /* ── Fetch real-time weather from Open-Meteo (FREE, no API key) ── */
  async getWeather() {
    if (this.cache && Date.now() - this.cacheTime < this.CACHE_DURATION) return this.cache;

    const loc = await this.getLocation();

    try {
      const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m&timezone=auto`;
      const r = await fetch(url);
      if (r.ok) {
        const d = await r.json();
        const c = d.current;
        const weatherCode = c.weather_code || 0;
        const desc = HeatAlert.WMO_DESCRIPTIONS[weatherCode] || 'ไม่ทราบสภาพอากาศ';
        const cityName = await this.getCityName(loc.lat, loc.lon);

        this.cache = {
          temp: Math.round(c.temperature_2m * 10) / 10,
          humidity: c.relative_humidity_2m,
          feelsLike: Math.round(c.apparent_temperature * 10) / 10,
          desc: desc,
          city: cityName,
          icon: this.getIconFromCode(weatherCode),
          wind: Math.round((c.wind_speed_10m / 3.6) * 10) / 10, // km/h → m/s
          source: 'live',
          weatherCode: weatherCode,
          lat: loc.lat,
          lon: loc.lon,
          updatedAt: c.time
        };
        this.cacheTime = Date.now();
        return this.cache;
      }
    } catch (e) {
      console.warn('Open-Meteo API error:', e);
    }

    // Fallback mock data (should rarely happen)
    const hour = new Date().getHours();
    const baseTemp = hour >= 10 && hour <= 15 ? 36 + Math.random() * 6 : 28 + Math.random() * 5;
    this.cache = {
      temp: Math.round(baseTemp * 10) / 10,
      humidity: 60 + Math.round(Math.random() * 25),
      feelsLike: Math.round((baseTemp + 3) * 10) / 10,
      desc: baseTemp > 38 ? 'ร้อนจัด' : 'อากาศร้อน',
      city: 'ไม่ทราบตำแหน่ง',
      icon: '01d',
      wind: 2 + Math.round(Math.random() * 5),
      source: 'mock'
    };
    this.cacheTime = Date.now();
    return this.cache;
  }

  /* ── WMO code → simple icon string ── */
  getIconFromCode(code) {
    if (code === 0) return '☀️';
    if (code <= 3) return '⛅';
    if (code <= 48) return '🌫️';
    if (code <= 57) return '🌦️';
    if (code <= 67) return '🌧️';
    if (code <= 77) return '❄️';
    if (code <= 82) return '🌧️';
    if (code >= 95) return '⛈️';
    return '🌤️';
  }

  /* ── Heat Index (Rothfusz regression) ── */
  calcHeatIndex(tempC, humidity) {
    const T = tempC * 9 / 5 + 32; // to Fahrenheit
    const R = humidity;
    if (T < 80) return tempC;
    let HI = -42.379 + 2.04901523 * T + 10.14333127 * R
      - 0.22475541 * T * R - 6.83783e-3 * T * T
      - 5.481717e-2 * R * R + 1.22874e-3 * T * T * R
      + 8.5282e-4 * T * R * R - 1.99e-6 * T * T * R * R;
    if (R < 13 && T >= 80 && T <= 112)
      HI -= ((13 - R) / 4) * Math.sqrt((17 - Math.abs(T - 95)) / 17);
    if (R > 85 && T >= 80 && T <= 87)
      HI += ((R - 85) / 10) * ((87 - T) / 5);
    return (HI - 32) * 5 / 9; // back to Celsius
  }

  getHeatRiskLevel(heatIndex) {
    if (heatIndex >= 54) return { level: 'extreme', label: 'อันตรายมาก', color: '#7F1D1D', risk: 100, advice: 'ห้ามออกนอกอาคาร! เสี่ยง Heat Stroke สูงมาก' };
    if (heatIndex >= 41) return { level: 'danger', label: 'อันตราย', color: '#DC2626', risk: 80, advice: 'หลีกเลี่ยงกิจกรรมกลางแจ้ง ดื่มน้ำทุก 15 นาที' };
    if (heatIndex >= 33) return { level: 'caution', label: 'ระวัง', color: '#F59E0B', risk: 50, advice: 'จำกัดกิจกรรมกลางแจ้ง พักในร่ม ดื่มน้ำบ่อยๆ' };
    return { level: 'safe', label: 'ปกติ', color: '#10B981', risk: 10, advice: 'สภาพอากาศปลอดภัย แต่ดื่มน้ำสม่ำเสมอ' };
  }

  calcPersonalRisk(heatIndex, profile = {}) {
    let risk = this.getHeatRiskLevel(heatIndex).risk;
    if (profile.age > 60) risk += 15;
    else if (profile.age > 50) risk += 8;
    if (profile.hasHypertension) risk += 10;
    if (profile.hasHeartDisease) risk += 12;
    if (profile.hasDiabetes) risk += 8;
    return Math.min(100, risk);
  }

  async getFullReport(profile) {
    const w = await this.getWeather();
    const hi = this.calcHeatIndex(w.temp, w.humidity);
    const riskLevel = this.getHeatRiskLevel(hi);
    const personalRisk = this.calcPersonalRisk(hi, profile);
    return { weather: w, heatIndex: Math.round(hi * 10) / 10, riskLevel, personalRisk, timestamp: Date.now() };
  }
}
