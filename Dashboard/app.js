  let isConnected = false;
  let currentMetrics = null;
  let currentMeasurementAt = null;
  let measurementFreshnessTimer = null;
  let dataSource = 'none';
  let lastDeliveryStatus = 'unknown';
  let lastAnalysisText = '';
  let currentDevicePhase = null;
  let workflowStep = 1;
  let serialPort = null;
  let serialReader = null;
  let serialWriter = null;
  let serialDisconnectRequested = false;
  let phaseCountdownTimer = null;
  let phaseCountdownDeadline = 0;
  let phaseCountdownDuration = 0;
  let actionFeedbackTimer = null;
  let lastDataReceivedAt = 0;
  let dataWatchdogTimer = null;
  let lastFingerDetected = false;

  const MEASUREMENT_HISTORY_KEY = 'bom7.dashboard.measurementHistory.v1';
  const HEART_DISPLAY_MODE_KEY = 'bom7.dashboard.heartDisplayMode.v1';
  const THEME_MODE_KEY = 'bom7.dashboard.theme.v1';
  const MAX_MEASUREMENT_HISTORY = 50;
  let measurementHistory = [];
  let historyStorageAvailable = true;
  let audioCtx = null;
  let audioEnabled = true;
  let heartDisplayMode = 'stress_only';
  let currentTheme = 'light';
  const pendingCommandTimers = new Map();

  let oscThemeColors = {
    background: '#d9dbd5',
    cardBg: '#e3e5de',
    grid: 'rgba(47, 54, 46, 0.14)',
    accent: '#506344',
    muted: '#5f685e'
  };

  function refreshThemeColors() {
    const styles = getComputedStyle(document.documentElement);
    oscThemeColors = {
      background: styles.getPropertyValue('--color-paper').trim() || '#d9dbd5',
      cardBg: styles.getPropertyValue('--color-paper-2').trim() || '#e3e5de',
      grid: styles.getPropertyValue('--color-rule').trim() || 'rgba(47, 54, 46, 0.14)',
      accent: styles.getPropertyValue('--color-accent').trim() || '#506344',
      muted: styles.getPropertyValue('--color-muted').trim() || '#5f685e'
    };
    if (window.Heart3D && typeof window.Heart3D.setThemeBackground === 'function') {
      window.Heart3D.setThemeBackground(oscThemeColors.cardBg);
    }
  }

  function applyTheme(theme) {
    currentTheme = theme === 'dark' ? 'dark' : 'light';
    if (currentTheme === 'dark') {
      document.documentElement.setAttribute('data-theme', 'dark');
    } else {
      document.documentElement.removeAttribute('data-theme');
    }
    try {
      window.localStorage.setItem(THEME_MODE_KEY, currentTheme);
    } catch (e) {}

    const sidebarBtn = document.getElementById('btnSidebarThemeToggle');
    if (sidebarBtn) {
      sidebarBtn.textContent = currentTheme === 'dark' ? 'Mode gelap: aktif' : 'Mode gelap: nonaktif';
    }
    const settingsBtn = document.getElementById('btnSettingsThemeToggle');
    if (settingsBtn) {
      settingsBtn.textContent = currentTheme === 'dark' ? 'Ganti ke Mode Terang' : 'Aktifkan Mode Gelap';
    }
    const themeDesc = document.getElementById('themeStatusDesc');
    if (themeDesc) {
      themeDesc.textContent = currentTheme === 'dark'
        ? 'Saat ini memakai tema gelap (Deep Forest Slate).'
        : 'Saat ini memakai tema terang (Warm Sage Paper).';
    }
    refreshThemeColors();
  }

  function toggleThemeMode() {
    applyTheme(currentTheme === 'dark' ? 'light' : 'dark');
  }

  function loadThemePreference() {
    let saved = 'light';
    try {
      const val = window.localStorage.getItem(THEME_MODE_KEY);
      if (val === 'dark' || val === 'light') saved = val;
    } catch (e) {}
    applyTheme(saved);
  }

  function changeHeartDisplayMode(mode) {
    heartDisplayMode = mode === 'always' ? 'always' : 'stress_only';
    try {
      window.localStorage.setItem(HEART_DISPLAY_MODE_KEY, heartDisplayMode);
    } catch (e) {}
    const sel = document.getElementById('heartDisplayModeSelect');
    if (sel && sel.value !== heartDisplayMode) sel.value = heartDisplayMode;
    if (window.Heart3D && typeof window.Heart3D.setDisplayMode === 'function') {
      window.Heart3D.setDisplayMode(heartDisplayMode);
    }
  }

  function loadHeartDisplayMode() {
    let saved = 'stress_only';
    try {
      const val = window.localStorage.getItem(HEART_DISPLAY_MODE_KEY);
      if (val === 'always' || val === 'stress_only') saved = val;
    } catch (e) {}
    changeHeartDisplayMode(saved);
  }

  function setStatusLabel(id, text, tone = 'neutral') {
    const element = document.getElementById(id);
    if (!element) return;
    element.textContent = text;
    element.classList.remove('status-ok', 'status-warning', 'status-bad', 'status-neutral');
    element.classList.add(`status-${tone}`);
  }

  function showActionFeedback(message, tone = 'info', duration = 5000) {
    const toast = document.getElementById('actionFeedbackToast');
    const messageElement = document.getElementById('actionFeedbackMessage');
    if (!toast || !messageElement) return;

    if (actionFeedbackTimer) {
      clearTimeout(actionFeedbackTimer);
      actionFeedbackTimer = null;
    }

    messageElement.textContent = message;
    toast.classList.remove('is-success', 'is-error', 'is-info');
    toast.classList.add(`is-${tone}`);
    toast.setAttribute('role', tone === 'error' ? 'alert' : 'status');
    toast.setAttribute('aria-live', tone === 'error' ? 'assertive' : 'polite');
    toast.hidden = false;

    if (duration > 0) {
      actionFeedbackTimer = setTimeout(dismissActionFeedback, duration);
    }
  }

  function dismissActionFeedback() {
    const toast = document.getElementById('actionFeedbackToast');
    if (actionFeedbackTimer) {
      clearTimeout(actionFeedbackTimer);
      actionFeedbackTimer = null;
    }
    if (toast) toast.hidden = true;
  }

  function setInlineActionFeedback(id, message, tone = '') {
    const element = document.getElementById(id);
    if (!element) return;
    element.textContent = message;
    element.classList.remove('is-success', 'is-error', 'is-info');
    if (tone) element.classList.add(`is-${tone}`);
  }

  function isValidHistoryEntry(entry) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
    const values = [entry.bpm, entry.spo2, entry.rmssd, entry.sdnn, entry.ratio, entry.beats];
    return typeof entry.id === 'string'
      && entry.id.length > 0
      && typeof entry.timestamp === 'string'
      && Number.isFinite(Date.parse(entry.timestamp))
      && entry.source === 'device'
      && values.every(value => typeof value === 'number' && Number.isFinite(value))
      && entry.bpm >= 20 && entry.bpm <= 250
      && entry.spo2 >= 0 && entry.spo2 <= 100
      && entry.rmssd >= 0 && entry.sdnn >= 0 && entry.ratio >= 0
      && Number.isInteger(entry.beats) && entry.beats >= 1;
  }

  function setMeasurementHistoryStatus(message, tone = '') {
    setInlineActionFeedback('measurementHistoryStatus', message, tone);
  }

  function updateMeasurementFreshness() {
    const badge = document.getElementById('measurementFreshnessBadge');
    const details = document.getElementById('measurementFreshnessDetails');
    const freshness = document.getElementById('measurementFreshness');
    if (!badge || !details || !freshness) return;

    badge.classList.remove('status-ok', 'status-warning', 'status-neutral');
    if (!currentMetrics || !currentMeasurementAt) {
      freshness.hidden = true;
      badge.textContent = 'Menunggu hasil';
      badge.classList.add('status-neutral');
      details.textContent = '';
      return;
    }

    freshness.hidden = false;
    const ageMs = Math.max(0, Date.now() - currentMeasurementAt);
    const receivedAt = new Date(currentMeasurementAt).toLocaleString('id-ID', {
      dateStyle: 'medium',
      timeStyle: 'short'
    });

    if (dataSource === 'simulation') {
      badge.textContent = 'SIMULASI · Data contoh';
      badge.classList.add('status-warning');
      details.textContent = 'Bukan hasil sensor; tidak disimpan ke riwayat asli.';
      return;
    }

    const measurementInProgress = ['stabilizing', 'acquiring'].includes(currentDevicePhase);
    const isStale = ageMs >= 5 * 60 * 1000 || !serialPort || measurementInProgress;
    badge.textContent = isStale ? 'Hasil lama' : 'Hasil terbaru';
    badge.classList.add(isStale ? 'status-warning' : 'status-ok');
    let message = `Diterima ${receivedAt}.`;
    if (!serialPort) {
      message = `USB terputus · diterima ${receivedAt}.`;
    } else if (measurementInProgress) {
      message = `Pengukuran berlangsung · hasil sebelumnya ${receivedAt}.`;
    }
    details.textContent = message;
  }

  function renderMeasurementHistory() {
    const body = document.getElementById('measurementHistoryBody');
    if (!body) return;

    const fragment = document.createDocumentFragment();
    if (measurementHistory.length === 0) {
      const row = document.createElement('tr');
      const cell = document.createElement('td');
      cell.colSpan = 8;
      cell.textContent = 'Belum ada pengukuran tersimpan.';
      row.appendChild(cell);
      fragment.appendChild(row);
    } else {
      measurementHistory.forEach(entry => {
        const row = document.createElement('tr');
        const values = [
          new Date(entry.timestamp).toLocaleString('id-ID', {
            dateStyle: 'medium',
            timeStyle: 'short'
          }),
          'ESP32',
          entry.bpm.toFixed(1),
          `${entry.spo2.toFixed(1)}%`,
          `${entry.rmssd.toFixed(1)} ms`,
          `${entry.sdnn.toFixed(1)} ms`,
          entry.ratio.toFixed(2),
          String(entry.beats)
        ];
        values.forEach(value => {
          const cell = document.createElement('td');
          cell.textContent = value;
          row.appendChild(cell);
        });
        fragment.appendChild(row);
      });
    }
    body.replaceChildren(fragment);
  }

  function loadMeasurementHistory() {
    try {
      const stored = window.localStorage.getItem(MEASUREMENT_HISTORY_KEY);
      if (stored) {
        const payload = JSON.parse(stored);
        if (!payload
          || payload.format !== 'bom7-measurement-history'
          || payload.version !== 1
          || !Array.isArray(payload.entries)) {
          throw new Error('Format riwayat tidak dikenali atau datanya rusak.');
        }
        measurementHistory = payload.entries
          .filter(isValidHistoryEntry)
          .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
          .slice(0, MAX_MEASUREMENT_HISTORY);
      }
      setMeasurementHistoryStatus(
        `Tersimpan di browser ini · ${measurementHistory.length} dari ${MAX_MEASUREMENT_HISTORY} hasil asli.`,
        'info'
      );
    } catch (error) {
      historyStorageAvailable = false;
      const message = `Riwayat tidak dapat dibaca dan tidak ditimpa: ${error.message}`;
      setMeasurementHistoryStatus(message, 'error');
      showActionFeedback(message, 'error', 0);
    }
    renderMeasurementHistory();
  }

  function saveMeasurementHistory() {
    if (!historyStorageAvailable) return false;
    try {
      window.localStorage.setItem(MEASUREMENT_HISTORY_KEY, JSON.stringify({
        format: 'bom7-measurement-history',
        version: 1,
        entries: measurementHistory
      }));
      return true;
    } catch (error) {
      historyStorageAvailable = false;
      const message = `Riwayat pengukuran ini tidak dapat disimpan di browser: ${error.message}`;
      setMeasurementHistoryStatus(message, 'error');
      showActionFeedback(message, 'error', 0);
      return false;
    }
  }

  function addMeasurementHistoryEntry(data) {
    if (dataSource !== 'device') return; // Simulasi/data contoh tidak tercampur dengan riwayat asli
    const entry = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      timestamp: new Date().toISOString(),
      source: 'device',
      bpm: data.bpm,
      spo2: data.spo2,
      rmssd: data.rmssd,
      sdnn: data.sdnn,
      ratio: data.ratio,
      beats: data.beats
    };
    measurementHistory.unshift(entry);
    measurementHistory = measurementHistory.slice(0, MAX_MEASUREMENT_HISTORY);
    const saved = saveMeasurementHistory();
    renderMeasurementHistory();
    if (saved) {
      setMeasurementHistoryStatus(
        `Tersimpan di browser ini · ${measurementHistory.length} dari ${MAX_MEASUREMENT_HISTORY} hasil asli.`,
        'success'
      );
    } else {
      setMeasurementHistoryStatus(
        'Pengukuran terbaru hanya tersedia selama tab ini terbuka; riwayat tidak dapat disimpan di browser.',
        'error'
      );
    }
  }

  function clearMeasurementHistory() {
    if (measurementHistory.length === 0 && historyStorageAvailable) {
      showActionFeedback('Belum ada riwayat yang perlu dihapus.', 'info');
      return;
    }
    if (!window.confirm('Hapus semua riwayat pengukuran yang tersimpan di browser ini? Tindakan ini tidak dapat dibatalkan.')) {
      return;
    }
    try {
      window.localStorage.removeItem(MEASUREMENT_HISTORY_KEY);
      measurementHistory = [];
      historyStorageAvailable = true;
      renderMeasurementHistory();
      setMeasurementHistoryStatus('Riwayat pengukuran dihapus dari browser ini.', 'success');
      showActionFeedback('Riwayat pengukuran berhasil dihapus.', 'success');
    } catch (error) {
      historyStorageAvailable = false;
      const message = `Riwayat tidak dapat dihapus: ${error.message}`;
      setMeasurementHistoryStatus(message, 'error');
      showActionFeedback(message, 'error', 0);
    }
  }

  function clearPendingCommandTimers() {
    pendingCommandTimers.forEach(timer => clearTimeout(timer));
    pendingCommandTimers.clear();
  }

  function clearLiveMetricDisplayOnly() {
    document.getElementById('numBpm').innerText = '--';
    document.getElementById('numSpo2').innerText = '--';
    document.getElementById('numRmssd').innerText = '--';
    document.getElementById('numSdnn').innerText = '--';
    document.getElementById('numRatio').innerText = '--';
    const stressEl = document.getElementById('stressEstimateLabel');
    if (stressEl) stressEl.innerText = '--';
    ['badgeBpm', 'badgeSpo2', 'badgeRmssd', 'badgeRatio'].forEach(id => {
      const el = document.getElementById(id);
      if (el) {
        el.innerText = '--';
        el.classList.remove('status-ok', 'status-warning', 'status-bad');
      }
    });
    document.getElementById('lblCapturedBeats').innerText = '0 detak terbaca';
  }

  function updatePhaseFeedback(phase, startCountdown = false) {
    const feedbackText = document.getElementById('phaseFeedbackText');
    const feedbackCountdown = document.getElementById('phaseFeedbackCountdown');
    const feedback = document.getElementById('phaseFeedback');
    const isSimulation = dataSource === 'simulation';
    const phaseConfig = {
      idle: {
        message: serialPort
          ? 'Letakkan jari di sensor. Hitung mundur dimulai saat sensor mendeteksinya.'
          : 'Sambungkan ESP32 untuk mulai mengukur.',
        duration: 0
      },
      stabilizing: {
        message: isSimulation
          ? 'Simulasi (100 detik): tahap persiapan sensor 10 detik.'
          : 'Jari terdeteksi. Siapkan sensor 10 detik (data dibuang).',
        duration: 10000
      },
      acquiring: {
        message: isSimulation
          ? 'Simulasi (100 detik): mengukur 90 detik tanpa membaca sensor asli.'
          : 'Sedang mengukur 90 detik. Tahan jari tetap diam.',
        duration: 90000
      },
      calculating: {
        message: isSimulation
          ? 'Simulasi: menghitung hasil...'
          : 'Pengukuran 90 detik selesai. Menghitung hasil (1–2 detik)...',
        duration: 0
      },
      reporting: { message: 'Menyiapkan ringkasan hasil...', duration: 0 },
      waiting_for_removal: {
        message: isSimulation
          ? 'Simulasi selesai. Hasil dibekukan (tidak masuk riwayat asli).'
          : 'Selesai. Hasil akhir dibekukan. Lepas jari untuk mengulang.',
        duration: 0
      },
      repeat_measurement: {
        message: 'Ulangi pengukuran — sinyal/interval valid kurang dari 70%.',
        duration: 0
      },
      disconnected: { message: 'Koneksi ESP32 terputus. Pengukuran dihentikan.', duration: 0 },
      simulation: { message: 'SIMULASI aktif. Bukan hasil sensor asli.', duration: 0 }
    };
    const config = phaseConfig[phase] || phaseConfig.idle;

    if (phaseCountdownTimer) {
      clearInterval(phaseCountdownTimer);
      phaseCountdownTimer = null;
    }
    if (feedbackText) feedbackText.textContent = config.message;
    if (feedback) {
      feedback.classList.toggle('is-active', !isSimulation && (phase === 'stabilizing' || phase === 'acquiring'));
      feedback.classList.toggle('is-disconnected', phase === 'disconnected' || phase === 'repeat_measurement');
      feedback.classList.toggle('is-simulation', isSimulation || phase === 'simulation');
    }

    phaseCountdownDuration = config.duration;
    phaseCountdownDeadline = startCountdown && config.duration > 0
      ? Date.now() + config.duration
      : 0;

    const updateCountdown = () => {
      const remainingMs = Math.max(0, phaseCountdownDeadline - Date.now());
      const remainingSeconds = Math.ceil(remainingMs / 1000);
      const progress = phaseCountdownDuration > 0
        ? Math.min(1, Math.max(0, 1 - remainingMs / phaseCountdownDuration))
        : 0;

      if (feedbackCountdown) {
        feedbackCountdown.textContent = phaseCountdownDeadline
          ? `${String(Math.floor(remainingSeconds / 60)).padStart(2, '0')}:${String(remainingSeconds % 60).padStart(2, '0')}`
          : '';
      }

      const timedStep = phase === 'stabilizing' ? 2 : (phase === 'acquiring' ? 3 : 0);
      for (let step = 1; step <= 5; step++) {
        const countdown = document.getElementById(`phaseCountdown${step}`);
        if (countdown && (step === 2 || step === 3)) {
          if (step === timedStep && phaseCountdownDeadline) {
            countdown.textContent = feedbackCountdown ? feedbackCountdown.textContent : '';
            countdown.classList.add('is-counting');
          } else {
            countdown.textContent = step === 2 ? '10 detik' : '90 detik';
            countdown.classList.remove('is-counting');
          }
        }
      }
      renderWorkflowConnectors(progress, phaseCountdownDeadline > 0);

      if (phaseCountdownDeadline && remainingMs <= 0) {
        clearInterval(phaseCountdownTimer);
        phaseCountdownTimer = null;
      }
    };

    updateCountdown();
    if (phaseCountdownDeadline) {
      phaseCountdownTimer = setInterval(updateCountdown, 200);
    }
    updateMeasurementFreshness();
  }

  function renderWorkflowConnectors(activeProgress = 0, isTimedPhase = false) {
    for (let step = 1; step < 5; step++) {
      const node = document.getElementById(`stepNode${step}`);
      if (!node) continue;
      const progress = step < workflowStep
        ? 1
        : (step === workflowStep && isTimedPhase ? activeProgress : 0);
      node.style.setProperty('--connector-ratio', progress.toFixed(3));
      node.classList.toggle('has-running-connector', step === workflowStep && isTimedPhase);
    }
  }

  function setCommandControlsEnabled(enabled) {
    ['serialInputBox', 'btnSerialSend', 'btnBuzzerDeviceTest'].forEach(id => {
      const element = document.getElementById(id);
      if (element) element.disabled = !enabled;
    });
  }

  function trackPendingCommand(command) {
    const existingTimer = pendingCommandTimers.get(command);
    if (existingTimer) clearTimeout(existingTimer);
    const timer = setTimeout(() => {
      pendingCommandTimers.delete(command);
      logToSerialConsole(`ESP32 belum menjawab perintah ${command}.`, 't-rose');
      if (command === 'BEEP_TEST') {
        const message = 'ESP32 belum menjawab uji bunyi. Periksa sambungan USB, lalu coba lagi.';
        setInlineActionFeedback('buzzerTestStatus', message, 'error');
        showActionFeedback(message, 'error', 0);
      } else if (command === 'STATUS') {
        showActionFeedback(
          'ESP32 belum merespons. Pastikan program sudah diunggah dan Serial Monitor Arduino IDE ditutup.',
          'error',
          0
        );
      } else if (command === 'CALIB_TEST') {
        showActionFeedback(
          'Sensor tidak menjawab. Periksa sambungan MAX30102, lalu ulangi pemeriksaan.',
          'error',
          0
        );
      }
    }, 5000);
    pendingCommandTimers.set(command, timer);
  }

  function initAudio() {
    try {
      if (!audioCtx) {
        const AudioContextClass = window.AudioContext || window.webkitAudioContext;
        if (AudioContextClass) audioCtx = new AudioContextClass();
      }
      if (audioCtx && audioCtx.state === 'suspended') {
        audioCtx.resume().catch(error => {
          logToSerialConsole(`Suara gagal diaktifkan: ${error.message}`, 't-rose');
        });
      }
    } catch (error) {
      logToSerialConsole(`Suara tidak dapat dimulai: ${error.message}`, 't-rose');
    }
    return !!audioCtx;
  }

  function playBuzzerTone(freq = 2400, durationMs = 100, beeps = 1) {
    if (!audioEnabled) return;
    if (!initAudio()) {
      logToSerialConsole('Fitur bunyi tidak tersedia pada browser ini.', 't-rose');
      return;
    }

    let delay = 0;
    for (let i = 0; i < beeps; i++) {
      setTimeout(() => {
        try {
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'square';
          osc.frequency.setValueAtTime(freq, audioCtx.currentTime);

          gain.gain.setValueAtTime(0.08, audioCtx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + (durationMs / 1000));

          osc.connect(gain);
          gain.connect(audioCtx.destination);
          osc.start();
          osc.stop(audioCtx.currentTime + (durationMs / 1000));
        } catch (error) {
          logToSerialConsole(`Contoh bunyi gagal diputar: ${error.message}`, 't-rose');
        }
      }, delay);
      delay += durationMs + 100;
    }
  }

  function toggleAudio() {
    audioEnabled = !audioEnabled;
    const lbl = document.getElementById('audioLabel');
    if (lbl) lbl.innerText = audioEnabled ? 'Suara: aktif' : 'Suara: mati';
    const button = document.getElementById('btnAudioToggle');
    if (button) button.setAttribute('aria-pressed', String(audioEnabled));
    if (audioEnabled) playBuzzerTone(2400, 80, 1);
  }

  function switchTab(viewId) {
    const tabs = ['telemetri', 'terminal', 'laporan', 'panduan', 'hardware', 'pengaturan', 'kendala'];
    if (!tabs.includes(viewId) || !document.getElementById(`view-${viewId}`)) return;

    tabs.forEach(t => {
      const sec = document.getElementById('view-' + t);
      const btn = document.getElementById('tab-' + t);
      const isActive = t === viewId;
      if (isActive) {
        if (sec) sec.classList.add('is-active');
        if (btn) {
          btn.classList.add('is-active');
          btn.setAttribute('aria-current', 'page');
        }
      } else {
        if (sec) sec.classList.remove('is-active');
        if (btn) {
          btn.classList.remove('is-active');
          btn.removeAttribute('aria-current');
        }
      }
    });

    if (window.Heart3D && typeof window.Heart3D.setViewVisible === 'function') {
      window.Heart3D.setViewVisible(viewId === 'telemetri');
    }

    if (viewId === 'telemetri') {
      setTimeout(() => initOscilloscope(), 50);
    }
  }

  function showDashboardNotice(message) {
    const notice = document.getElementById('disconnectedNotice');
    if (!notice) return;
    notice.textContent = message;
    notice.style.display = 'block';
    showActionFeedback(message, 'error', 0);
  }

  // ==========================================================================
  // RESET / DISCONNECTED BLANK STATE
  // ==========================================================================
  function resetToDisconnected() {
    if (serialPort) {
      showDashboardNotice('Putuskan ESP32 sebelum menghapus angka yang sedang tampil.');
      logToSerialConsole('Putuskan ESP32 sebelum menghapus angka yang sedang tampil.', 't-dim');
      return;
    }
    if (simTimer) {
      clearInterval(simTimer);
      simTimer = null;
    }
    if (phaseCountdownTimer) {
      clearInterval(phaseCountdownTimer);
      phaseCountdownTimer = null;
    }
    dismissActionFeedback();
    setInlineActionFeedback('telemetryActionStatus', '');
    setInlineActionFeedback('reportActionStatus', '');
    const simulationButton = document.getElementById('btnRunSim100s');
    if (simulationButton) simulationButton.innerText = 'Simulasi 100 detik';

    isConnected = false;
    currentMetrics = null;
    currentMeasurementAt = null;
    dataSource = 'none';
    lastDeliveryStatus = 'unknown';
    lastAnalysisText = '';
    currentDevicePhase = null;
    lastFingerDetected = false;
    lastDataReceivedAt = 0;
    phaseCountdownDeadline = 0;
    phaseCountdownDuration = 0;
    activePresetKey = null;
    clearPendingCommandTimers();
    setCommandControlsEnabled(true);

    setStatusLabel('hwStatusLabel', 'Belum terhubung', 'bad');
    setStatusLabel('portStatusLabel', 'Belum terhubung', 'neutral');
    setStatusLabel('wifiStatusLabel', 'Menunggu data ESP32', 'neutral');
    setStatusLabel('sensorStatusLabel', 'Menunggu data ESP32', 'neutral');
    document.getElementById('btnSerialConnect').innerText = 'Sambungkan ESP32';

    const notice = document.getElementById('disconnectedNotice');
    if (notice) {
      notice.textContent = 'Data contoh tersedia jika ESP32 belum tersambung.';
      notice.style.display = 'none';
    }
    const examples = document.getElementById('monitoringExamples');
    if (examples) examples.open = false;

    clearLiveMetricDisplayOnly();

    document.getElementById('barBpm').style.width = '0%';
    document.getElementById('barSpo2').style.width = '0%';
    document.getElementById('barRmssd').style.width = '0%';
    document.getElementById('barSdnn').style.width = '0%';

    document.getElementById('liveBeatIndicator').innerText = 'MENUNGGU';
    clearPpgSamples();

    document.getElementById('aiSummaryText').innerText = 'Ringkasan muncul setelah pengukuran.';
    document.getElementById('rawMetricsStreamLine').innerText =
      'Detak jantung: -- per menit | Kadar oksigen darah: --% | Jarak antar detak: -- ms';
    document.getElementById('telePillStatus').innerText = 'Belum ada data';
    document.getElementById('telePillStatus').classList.remove('status-ok', 'status-warning', 'status-bad');

    document.getElementById('teleBpm').innerText = '--';
    document.getElementById('teleSpo2').innerText = '--';
    document.getElementById('teleRmssd').innerText = '--';
    document.getElementById('teleSdnn').innerText = '--';
    document.getElementById('teleRatio').innerText = '--';
    document.getElementById('teleAiSummary').innerText = 'Belum ada hasil. Sambungkan ESP32.';
    document.getElementById('rawJsonPayloadBox').innerText = '{\n  "status": "disconnected",\n  "metrics": null\n}';

    ['normal', 'stress', 'hypoxia', 'tachy'].forEach(k => {
      const b = document.getElementById('btn-p-' + k);
      if (b) b.classList.remove('active-preset');
    });

    if (window.Heart3D && typeof window.Heart3D.reset === 'function') {
      window.Heart3D.reset();
    }

    setWorkflowStep(1);
    updatePhaseFeedback('idle');
    updateMeasurementFreshness();
    logToSerialConsole('Data tampilan dihapus.', 't-dim');
  }

  function stopDataWatchdog() {
    if (dataWatchdogTimer) {
      clearInterval(dataWatchdogTimer);
      dataWatchdogTimer = null;
    }
  }

  function startDataWatchdog() {
    stopDataWatchdog();
    dataWatchdogTimer = setInterval(() => {
      if (!serialPort || lastDataReceivedAt === 0) return;
      const silenceMs = Date.now() - lastDataReceivedAt;
      if (silenceMs > 3000) {
        const wasMeasuring = ['stabilizing', 'acquiring', 'calculating'].includes(currentDevicePhase);
        if (wasMeasuring || lastFingerDetected) {
          lastFingerDetected = false;
          currentDevicePhase = 'idle';
          phaseCountdownDeadline = 0;
          phaseCountdownDuration = 0;
          setWorkflowStep(1);
          updatePhaseFeedback('idle');
          if (wasMeasuring) {
            clearLiveMetricDisplayOnly();
            showActionFeedback(
              'Data sensor berhenti lebih dari 3 detik. Pengukuran dibatalkan, kembali ke Tahap 1.',
              'error',
              6000
            );
          }
          if (window.Heart3D) {
            window.Heart3D.setBPM(0);
            window.Heart3D.setFinger(false);
            window.Heart3D.setPhase('idle');
          }
        }
      }
    }, 500);
  }

  function markSerialDisconnected(intentional = false) {
    stopDataWatchdog();
    isConnected = false;
    currentDevicePhase = null;
    lastFingerDetected = false;
    lastDataReceivedAt = 0;
    phaseCountdownDeadline = 0;
    phaseCountdownDuration = 0;
    updatePhaseFeedback('disconnected');
    setWorkflowStep(1);
    clearPendingCommandTimers();
    setCommandControlsEnabled(true);
    setStatusLabel('hwStatusLabel', 'Belum terhubung', 'bad');
    setStatusLabel('portStatusLabel', 'Belum terhubung', 'neutral');
    ['wifiStatusLabel', 'sensorStatusLabel'].forEach(id => {
      const element = document.getElementById(id);
      if (element && element.textContent !== '--') {
        element.textContent = `Terakhir: ${element.textContent}`;
        element.classList.remove('status-ok', 'status-warning', 'status-bad');
        element.classList.add('status-neutral');
      }
    });
    document.getElementById('btnSerialConnect').innerText = 'Sambungkan ESP32';
    document.getElementById('liveBeatIndicator').innerText = currentMetrics ? 'HASIL TERAKHIR' : 'MENUNGGU';

    if (window.Heart3D) {
      window.Heart3D.setBPM(0);
      window.Heart3D.setFinger(false);
      window.Heart3D.setConnected(false);
      window.Heart3D.setPhase('disconnected');
    }

    const notice = document.getElementById('disconnectedNotice');
    if (notice) {
      notice.textContent = currentMetrics
        ? 'USB terputus. Hasil terakhir tetap ditampilkan, tetapi bukan data langsung.'
        : 'Belum terhubung. Pilih data contoh atau sambungkan ESP32.';
      notice.style.display = 'block';
    }
    if (!intentional) {
      showActionFeedback(
        'Koneksi USB terputus. Sambungkan ESP32 kembali untuk melanjutkan.',
        'error',
        0
      );
    }
    updateMeasurementFreshness();
    logToSerialConsole('USB terputus. Pengukuran dihentikan dan kembali ke Tahap 1.', 't-dim');
  }

  // Preset Data for Test (SIMULASI)
  const presetData = {
    normal: { bpm: 76.4, spo2: 98.2, rmssd: 48.5, sdnn: 54.0, ratio: 1.11, beats: 114, label: 'contoh umum' },
    stress: { bpm: 88.0, spo2: 97.5, rmssd: 18.2, sdnn: 42.1, ratio: 2.31, beats: 132, label: 'variasi detak rendah' },
    hypoxia: { bpm: 96.0, spo2: 89.4, rmssd: 22.0, sdnn: 35.0, ratio: 1.59, beats: 144, label: 'oksigen rendah' },
    tachy: { bpm: 112.5, spo2: 96.8, rmssd: 14.5, sdnn: 28.0, ratio: 1.93, beats: 168, label: 'detak cepat' }
  };

  let activePresetKey = null;

  function setMetricBadge(id, label, tone) {
    const badge = document.getElementById(id);
    if (!badge) return;
    badge.textContent = label;
    badge.classList.remove('status-ok', 'status-warning', 'status-bad');
    badge.classList.add(`status-${tone}`);
  }

  function getStressEstimateLabel(rmssd) {
    if (!Number.isFinite(rmssd)) return '--';
    if (rmssd >= 40) return 'Perkiraan rendah (sesuai acuan)';
    if (rmssd >= 25) return 'Perkiraan sedang';
    return 'Perkiraan tinggi';
  }

  function renderMetricValues(data) {
    document.getElementById('numBpm').innerText = data.bpm.toFixed(1);
    document.getElementById('numSpo2').innerText = data.spo2.toFixed(1);
    document.getElementById('numRmssd').innerText = data.rmssd.toFixed(1);
    document.getElementById('numSdnn').innerText = data.sdnn.toFixed(1);
    document.getElementById('numRatio').innerText = data.ratio.toFixed(2);

    const stressEl = document.getElementById('stressEstimateLabel');
    if (stressEl) {
      stressEl.innerText = data.stressEstimate || getStressEstimateLabel(data.rmssd);
    }

    const bpmLabel = data.bpm < 60
      ? ['Rendah', 'warning']
      : (data.bpm <= 90 ? ['Normal', 'ok'] : (data.bpm <= 105 ? ['Waspada', 'warning'] : ['Tinggi', 'bad']));
    const spo2Label = data.spo2 >= 96
      ? ['Normal', 'ok']
      : (data.spo2 >= 93 ? ['Waspada', 'warning'] : ['Bahaya', 'bad']);
    const rmssdLabel = data.rmssd >= 40
      ? ['Sesuai acuan', 'ok']
      : (data.rmssd >= 25 ? ['Sedang', 'warning'] : ['Rendah', 'warning']);
    const ratioInRange = data.ratio >= 0.8 && data.ratio <= 1.5;
    setMetricBadge('badgeBpm', bpmLabel[0], bpmLabel[1]);
    setMetricBadge('badgeSpo2', spo2Label[0], spo2Label[1]);
    setMetricBadge('badgeRmssd', rmssdLabel[0], rmssdLabel[1]);
    setMetricBadge('badgeRatio', ratioInRange ? 'Sesuai acuan' : 'Di luar acuan', ratioInRange ? 'ok' : 'warning');

    document.getElementById('barBpm').style.width = Math.min(100, Math.max(10, ((data.bpm - 40) / 100) * 100)) + '%';
    document.getElementById('barSpo2').style.width = Math.min(100, Math.max(10, ((data.spo2 - 80) / 20) * 100)) + '%';
    document.getElementById('barRmssd').style.width = Math.min(100, Math.max(10, (data.rmssd / 80) * 100)) + '%';
    document.getElementById('barSdnn').style.width = Math.min(100, Math.max(10, (data.sdnn / 90) * 100)) + '%';

    document.getElementById('lblCapturedBeats').innerText = `${data.beats} detak terbaca`;
    document.getElementById('teleBpm').innerText = data.bpm;
    document.getElementById('teleSpo2').innerText = data.spo2;
    document.getElementById('teleRmssd').innerText = data.rmssd;
    document.getElementById('teleSdnn').innerText = data.sdnn;
    document.getElementById('teleRatio').innerText = data.ratio;
  }

  function setPreset(key, fromWorkflowSim = false) {
    const data = presetData[key];
    if (!data) return;
    if (serialPort) {
      showDashboardNotice('Putuskan ESP32 sebelum memilih data contoh.');
      logToSerialConsole('Putuskan ESP32 untuk memilih data contoh.', 't-dim');
      return;
    }

    isConnected = true;
    currentMetrics = data;
    currentMeasurementAt = Date.now();
    dataSource = 'simulation';
    if (!fromWorkflowSim) clearPpgSamples();
    activePresetKey = key;
    const examples = document.getElementById('monitoringExamples');
    if (examples) examples.open = false;

    const notice = document.getElementById('disconnectedNotice');
    if (notice) notice.style.display = 'none';

    setStatusLabel('hwStatusLabel', 'SIMULASI', 'warning');
    setStatusLabel('portStatusLabel', 'Tidak digunakan', 'neutral');
    setStatusLabel('wifiStatusLabel', 'Tidak diuji', 'neutral');
    setStatusLabel('sensorStatusLabel', 'Data contoh', 'warning');

    ['normal', 'stress', 'hypoxia', 'tachy'].forEach(k => {
      const b = document.getElementById('btn-p-' + k);
      if (b) {
        if (k === key) b.classList.add('active-preset');
        else b.classList.remove('active-preset');
      }
    });

    renderMetricValues(data);
    // Tidak memanggil addMeasurementHistoryEntry: data contoh/simulasi tidak tercampur dengan riwayat asli
    updateMeasurementFreshness();
    document.getElementById('aiSummaryText').innerText =
      `SIMULASI (${data.label}): perkiraan stres ${getStressEstimateLabel(data.rmssd).toLowerCase()} (bergantung durasi pengukuran 90 detik, bukan diagnosis medis).`;
    document.getElementById('rawMetricsStreamLine').innerText =
      `Detak jantung: ${data.bpm} per menit | Kadar oksigen darah: ${data.spo2}% | Jarak antar detak: ${data.rmssd} ms`;
    document.getElementById('telePillStatus').innerText = 'SIMULASI';
    document.getElementById('telePillStatus').classList.remove('status-ok', 'status-bad');
    document.getElementById('telePillStatus').classList.add('status-warning');
    document.getElementById('teleAiSummary').innerText =
      'Data contoh (SIMULASI), bukan hasil sensor atau ringkasan otomatis. Tidak disimpan ke riwayat asli.';

    const payload = {
      type: 'simulation',
      device_id: 'SIMULASI_LOCAL',
      sampling_duration_sec: 90,
      valid_beats_captured: data.beats,
      metrics: {
        heart_rate_bpm: data.bpm,
        spo2_percent: data.spo2,
        hrv_rmssd_ms: data.rmssd,
        hrv_sdnn_ms: data.sdnn,
        sdnn_rmssd_ratio: data.ratio,
        stress_estimate: getStressEstimateLabel(data.rmssd)
      }
    };
    document.getElementById('rawJsonPayloadBox').innerText = JSON.stringify(payload, null, 2);

    if (window.Heart3D) {
      window.Heart3D.setSimulation(true);
      window.Heart3D.setFinger(true);
      window.Heart3D.setPhase(fromWorkflowSim ? 'acquiring' : 'simulation');
      window.Heart3D.setBPM(data.bpm);
    }

    if (!fromWorkflowSim) {
      playBuzzerTone(2400, 100, 1);
      logToSerialConsole(`Data contoh (SIMULASI) ${data.label}: detak ${data.bpm} bpm, SpO2 ${data.spo2}%.`, 't-cyan');
    }
  }

  // ==========================================================================
  // OSCILLOSCOPE MONITOR (ESP32 200 Hz PPG stream)
  // ==========================================================================
  let oscCanvas = null;
  let oscCtx = null;
  let oscAnimId = null;
  let ppgSamples = [];
  let lastPpgSampleAt = 0;
  let browserPpgArrivalTimes = [];
  let espReportedHz = 0;
  let browserMeasuredHz = 0;
  const PPG_WINDOW_MS = 8000;
  const PPG_MAX_SAMPLES = 2000;

  function clearPpgSamples() {
    ppgSamples = [];
    browserPpgArrivalTimes = [];
    lastPpgSampleAt = 0;
    espReportedHz = 0;
    browserMeasuredHz = 0;
    const signalInfo = document.getElementById('ppgSignalInfo');
    if (signalInfo) signalInfo.textContent = 'Menunggu sinyal sensor';
  }

  function initOscilloscope() {
    oscCanvas = document.getElementById('oscilloscopeCanvas');
    if (!oscCanvas) return;
    const stage = oscCanvas.parentElement;
    oscCanvas.width = stage.clientWidth || 600;
    oscCanvas.height = stage.clientHeight || 200;
    oscCtx = oscCanvas.getContext('2d');

    if (!oscAnimId) {
      renderOscilloscopeLoop();
    }
  }

  function renderOscilloscopeLoop() {
    if (!oscCtx || !oscCanvas) {
      oscAnimId = requestAnimationFrame(renderOscilloscopeLoop);
      return;
    }

    const w = oscCanvas.width;
    const h = oscCanvas.height;
    if (w <= 0 || h <= 0) {
      oscAnimId = requestAnimationFrame(renderOscilloscopeLoop);
      return;
    }
    const centerY = h * 0.52;
    oscCtx.fillStyle = oscThemeColors.background;
    oscCtx.fillRect(0, 0, w, h);
    oscCtx.strokeStyle = oscThemeColors.grid;
    oscCtx.lineWidth = 1;
    oscCtx.beginPath();
    for (let x = 0; x <= w; x += w / 8) {
      oscCtx.moveTo(x, 0);
      oscCtx.lineTo(x, h);
    }
    for (let y = 0; y <= h; y += h / 4) {
      oscCtx.moveTo(0, y);
      oscCtx.lineTo(w, y);
    }
    oscCtx.stroke();

    const now = performance.now();
    const visibleSamples = ppgSamples.filter(sample => now - sample.receivedAt <= PPG_WINDOW_MS);
    const hasFreshSignal = serialPort
      && dataSource === 'device'
      && lastPpgSampleAt > 0
      && now - lastPpgSampleAt <= 1500;

    let indicator = 'MENUNGGU';
    if (hasFreshSignal) indicator = lastFingerDetected ? 'SINYAL SENSOR AKTIF' : 'STANDBY SENSOR';
    else if (serialPort) indicator = 'MENUNGGU SINYAL';
    else if (dataSource === 'simulation') indicator = 'SIMULASI';
    else if (dataSource === 'device' && ppgSamples.length) indicator = 'SINYAL LAMA';
    const indicatorElement = document.getElementById('liveBeatIndicator');
    if (indicatorElement && indicatorElement.textContent !== indicator) {
      indicatorElement.textContent = indicator;
    }

    if (visibleSamples.length > 0) {
      let amplitude = 100;
      visibleSamples.forEach(sample => {
        amplitude = Math.max(amplitude, Math.abs(sample.value));
      });

      oscCtx.beginPath();
      oscCtx.strokeStyle = hasFreshSignal ? oscThemeColors.accent : oscThemeColors.muted;
      oscCtx.lineWidth = 2;
      let previousSampleAt = 0;
      visibleSamples.forEach(sample => {
        const x = w - ((now - sample.receivedAt) / PPG_WINDOW_MS) * w;
        if (x < 0 || x > w) return;
        const y = centerY - (sample.value / amplitude) * (h * 0.42);
        if (previousSampleAt === 0 || sample.receivedAt - previousSampleAt > 200) {
          oscCtx.moveTo(x, y);
        } else {
          oscCtx.lineTo(x, y);
        }
        previousSampleAt = sample.receivedAt;
      });
      oscCtx.stroke();
    } else {
      oscCtx.fillStyle = oscThemeColors.muted;
      oscCtx.font = '12px monospace';
      oscCtx.textAlign = 'center';
      const emptyMessage = dataSource === 'simulation'
        ? 'SIMULASI — bukan sinyal sensor asli'
        : 'Menunggu sinyal dari sensor';
      oscCtx.fillText(emptyMessage, w / 2, centerY);
    }

    oscAnimId = requestAnimationFrame(renderOscilloscopeLoop);
  }

  function applyPpgSample(event) {
    const arrivedPerf = performance.now();
    const arrivedWall = Date.now();
    lastDataReceivedAt = arrivedWall;

    let addedCount = 0;
    let lastValue = 0;

    if (Array.isArray(event.ac) && event.ac.length > 0) {
      const dtMs = Number.isFinite(event.dt) && event.dt > 0 ? event.dt : 5;
      const n = event.ac.length;
      for (let i = 0; i < n; i++) {
        const val = event.ac[i];
        if (typeof val !== 'number' || !Number.isFinite(val)) continue;
        // Gunakan selisih waktu sampel ESP32 (dt) untuk penempatan grafik yang mulus
        const samplePerf = arrivedPerf - (n - 1 - i) * dtMs;
        ppgSamples.push({ value: val, receivedAt: samplePerf, espMs: (event.t0 || 0) + i * dtMs });
        browserPpgArrivalTimes.push(arrivedWall);
        lastValue = val;
        addedCount++;
      }
    } else if (typeof event.ir_ac === 'number' && Number.isFinite(event.ir_ac)) {
      ppgSamples.push({ value: event.ir_ac, receivedAt: arrivedPerf, espMs: event.t_ms || 0 });
      browserPpgArrivalTimes.push(arrivedWall);
      lastValue = event.ir_ac;
      addedCount = 1;
    }

    if (addedCount === 0) return;
    while (ppgSamples.length > PPG_MAX_SAMPLES) ppgSamples.shift();

    // Hitung sampling rate yang benar-benar diterima browser (jendela 2 detik terakhir)
    while (browserPpgArrivalTimes.length > 0 && arrivedWall - browserPpgArrivalTimes[0] > 2000) {
      browserPpgArrivalTimes.shift();
    }
    if (browserPpgArrivalTimes.length >= 20) {
      const spanSec = Math.max(0.25, (arrivedWall - browserPpgArrivalTimes[0]) / 1000);
      browserMeasuredHz = browserPpgArrivalTimes.length / spanSec;
    }
    if (Number.isFinite(event.hz) && event.hz > 0) {
      espReportedHz = event.hz;
    }

    if (typeof event.f === 'number') {
      const fingerNow = event.f === 1;
      if (fingerNow !== lastFingerDetected) {
        lastFingerDetected = fingerNow;
        if (window.Heart3D) window.Heart3D.setFinger(fingerNow);
      }
    }

    lastPpgSampleAt = arrivedPerf;
    isConnected = true;
    dataSource = 'device';

    const signalInfo = document.getElementById('ppgSignalInfo');
    if (signalInfo) {
      const espStr = espReportedHz > 0 ? `${espReportedHz.toFixed(1)} Hz ESP32` : '-- Hz ESP32';
      const brStr = browserMeasuredHz > 0 ? `${browserMeasuredHz.toFixed(1)} Hz browser` : 'mengukur laju...';
      signalInfo.textContent = `IR AC: ${lastValue} (${espStr} · ${brStr})`;
    }
  }

  // ==========================================================================
  // WEB SERIAL API (Real Connection)
  // ==========================================================================
  function updateDeviceStatus(event) {
    lastDataReceivedAt = Date.now();
    const previousPhase = currentDevicePhase;
    if (typeof event.phase === 'string') currentDevicePhase = event.phase;
    const phaseChanged = currentDevicePhase !== previousPhase;
    setCommandControlsEnabled(!['calculating', 'reporting'].includes(currentDevicePhase));
    setStatusLabel('hwStatusLabel', serialPort ? 'Terhubung' : 'Belum terhubung', serialPort ? 'ok' : 'bad');
    setStatusLabel('portStatusLabel', serialPort ? 'Terhubung' : 'Belum terhubung', serialPort ? 'ok' : 'neutral');

    if (typeof event.finger_detected === 'boolean') {
      lastFingerDetected = event.finger_detected;
      if (window.Heart3D) window.Heart3D.setFinger(event.finger_detected);
    }

    const sensorStatus = event.sensor_status;
    setStatusLabel(
      'sensorStatusLabel',
      sensorStatus === 'ready' ? 'Siap (200 Hz)' : (sensorStatus === 'error' ? 'Perlu diperiksa' : 'Menunggu data ESP32'),
      sensorStatus === 'ready' ? 'ok' : (sensorStatus === 'error' ? 'bad' : 'neutral')
    );

    const wifiMessages = {
      connected: event.ip
        ? `Terhubung · ${event.ip}${Number.isFinite(event.rssi) ? ` (${event.rssi} dBm)` : ''}`
        : 'Terhubung',
      ap_mode: event.wifi_error
        ? `Gagal Wi-Fi: ${event.wifi_error} · Mode AP (${event.ip || '192.168.4.1'})`
        : `Mode AP: ${event.ap_ssid || 'ESP32-C3-Setting'} (${event.ip || '192.168.4.1'})`,
      connecting: 'Menyambungkan...',
      failed: event.wifi_error ? `Gagal: ${event.wifi_error}` : 'Gagal terhubung',
      not_configured: 'Belum diatur',
      disconnected: event.wifi_error ? `Tidak terhubung: ${event.wifi_error}` : 'Tidak terhubung'
    };
    const wifiTone = event.wifi_status === 'connected'
      ? 'ok'
      : (event.wifi_error || event.wifi_status === 'failed'
        || event.wifi_status === 'not_configured'
        || event.wifi_status === 'disconnected'
        ? 'bad'
        : (event.wifi_status === 'ap_mode' ? 'warning' : 'neutral'));
    setStatusLabel('wifiStatusLabel', wifiMessages[event.wifi_status] || 'Menunggu data ESP32', wifiTone);

    const phaseSteps = {
      idle: 1,
      stabilizing: 2,
      acquiring: 3,
      calculating: 4,
      reporting: 4,
      waiting_for_removal: 5
    };
    if (phaseSteps[event.phase]) {
      setWorkflowStep(phaseSteps[event.phase]);
      if (phaseChanged) {
        updatePhaseFeedback(event.phase, true);
        if (event.phase === 'idle' && ['stabilizing', 'acquiring', 'calculating'].includes(previousPhase)) {
          // Pengukuran batal karena jari diangkat di tengah jalan
          clearLiveMetricDisplayOnly();
          if (window.Heart3D) window.Heart3D.setBPM(0);
        } else if (event.phase === 'stabilizing') {
          clearLiveMetricDisplayOnly();
          if (window.Heart3D) window.Heart3D.setBPM(0);
        }
      }
      if (window.Heart3D) {
        window.Heart3D.setConnected(true);
        window.Heart3D.setSimulation(false);
        window.Heart3D.setPhase(event.phase);
      }
    }
    updateMeasurementFreshness();
    if (event.message) logToSerialConsole(`Info perangkat: ${event.message}`, 't-dim');
  }

  function applyLiveTelemetry(event) {
    lastDataReceivedAt = Date.now();
    if (dataSource === 'simulation') return;
    dataSource = 'device';
    isConnected = true;

    const bpmValid = Boolean(event.bpm_valid) && Number.isFinite(event.bpm) && event.bpm >= 30 && event.bpm <= 200;
    if (bpmValid) {
      document.getElementById('numBpm').innerText = event.bpm.toFixed(1);
      const bpmLabel = event.bpm < 60
        ? ['Rendah', 'warning']
        : (event.bpm <= 90 ? ['Normal', 'ok'] : (event.bpm <= 105 ? ['Waspada', 'warning'] : ['Tinggi', 'bad']));
      setMetricBadge('badgeBpm', bpmLabel[0], bpmLabel[1]);
      document.getElementById('barBpm').style.width = Math.min(100, Math.max(10, ((event.bpm - 40) / 100) * 100)) + '%';
      if (window.Heart3D) window.Heart3D.setBPM(event.bpm);
    } else if (currentDevicePhase === 'acquiring') {
      document.getElementById('numBpm').innerText = '--';
      setMetricBadge('badgeBpm', 'Membaca...', 'neutral');
      if (window.Heart3D) window.Heart3D.setBPM(0);
    }

    if (Number.isFinite(event.spo2) && event.spo2 > 0) {
      document.getElementById('numSpo2').innerText = event.spo2.toFixed(1);
      const spo2Label = event.spo2 >= 96
        ? ['Normal', 'ok']
        : (event.spo2 >= 93 ? ['Waspada', 'warning'] : ['Bahaya', 'bad']);
      setMetricBadge('badgeSpo2', spo2Label[0], spo2Label[1]);
      document.getElementById('barSpo2').style.width = Math.min(100, Math.max(10, ((event.spo2 - 80) / 20) * 100)) + '%';
    }

    if (Number.isFinite(event.valid_beats) && Number.isFinite(event.total_beats)) {
      document.getElementById('lblCapturedBeats').innerText =
        `${event.valid_beats}/${event.total_beats} detak valid`;
    }
  }

  function applyLiveMeasurement(event) {
    lastDataReceivedAt = Date.now();
    const metrics = event.metrics || {};
    const rawValues = [
      metrics.heart_rate_bpm,
      metrics.spo2_percent,
      metrics.hrv_rmssd_ms,
      metrics.hrv_sdnn_ms,
      metrics.sdnn_rmssd_ratio,
      event.valid_beats_captured
    ];
    if (rawValues.some(value => typeof value !== 'number' || !Number.isFinite(value))) {
      logToSerialConsole('Data pengukuran ditolak karena ada nilai non-numerik/NaN.', 't-rose');
      return;
    }

    const data = {
      bpm: metrics.heart_rate_bpm,
      spo2: metrics.spo2_percent,
      rmssd: metrics.hrv_rmssd_ms,
      sdnn: metrics.hrv_sdnn_ms,
      ratio: metrics.sdnn_rmssd_ratio,
      beats: Math.round(event.valid_beats_captured),
      stressEstimate: typeof metrics.stress_estimate === 'string'
        ? metrics.stress_estimate
        : getStressEstimateLabel(metrics.hrv_rmssd_ms)
    };
    if (data.bpm < 20 || data.bpm > 250
      || data.spo2 < 0 || data.spo2 > 100
      || data.rmssd < 0 || data.sdnn < 0 || data.ratio < 0
      || !Number.isInteger(data.beats) || data.beats < 1) {
      logToSerialConsole(
        `Data pengukuran ditolak (BPM=${data.bpm}, SpO2=${data.spo2}, RMSSD=${data.rmssd}, beats=${data.beats}).`,
        't-rose'
      );
      return;
    }

    data.label = data.bpm < 60
      ? 'Detak rendah'
      : (data.bpm > 105 ? 'Detak tinggi' : (data.bpm > 90 ? 'Waspada' : 'Normal'));
    isConnected = true;
    currentMetrics = data;
    currentMeasurementAt = Date.now();
    dataSource = 'device';
    activePresetKey = null;

    const notice = document.getElementById('disconnectedNotice');
    if (notice) notice.style.display = 'none';
    ['normal', 'stress', 'hypoxia', 'tachy'].forEach(key => {
      const button = document.getElementById('btn-p-' + key);
      if (button) button.classList.remove('active-preset');
    });

    renderMetricValues(data);
    addMeasurementHistoryEntry(data);
    updateMeasurementFreshness();
    lastAnalysisText = '';
    lastDeliveryStatus = 'pending';
    document.getElementById('aiSummaryText').innerText =
      `Hasil 90 detik masuk (${data.stressEstimate}; perkiraan bergantung durasi). Menunggu ringkasan AI jika Wi-Fi aktif...`;
    document.getElementById('rawMetricsStreamLine').innerText =
      `Detak jantung: ${data.bpm} per menit | Kadar oksigen darah: ${data.spo2}% | Jarak antar detak: ${data.rmssd} ms`;
    document.getElementById('telePillStatus').innerText = 'Hasil selesai';
    document.getElementById('telePillStatus').classList.remove('status-warning', 'status-bad');
    document.getElementById('telePillStatus').classList.add('status-ok');
    document.getElementById('teleAiSummary').innerText =
      `Hasil 90 detik masuk. ${data.stressEstimate} (perkiraan berdasarkan RMSSD).`;
    document.getElementById('rawJsonPayloadBox').innerText = JSON.stringify(event, null, 2);

    if (window.Heart3D) {
      window.Heart3D.setSimulation(false);
      window.Heart3D.setBPM(data.bpm);
    }
  }

  function cleanAnalysisText(text) {
    return text
      .replace(/\*\*/g, '')
      .replace(/__(.*?)__/g, '$1')
      .replace(/`/g, '')
      .replace(/^\s*[-*]\s+/gm, '')
      .trim();
  }

  function applyConfigEvent(event) {
    const ssidInput = document.getElementById('cfgWifiSsid');
    if (ssidInput && typeof event.ssid === 'string' && !ssidInput.value) {
      ssidInput.value = event.ssid;
    }
    const modelInput = document.getElementById('cfgGroqModel');
    if (modelInput && typeof event.groq_model === 'string' && event.groq_model) {
      modelInput.value = event.groq_model;
    }
    const chatInput = document.getElementById('cfgTgChat');
    if (chatInput && typeof event.tg_chat === 'string' && !chatInput.value) {
      chatInput.value = event.tg_chat;
    }
    const nvsInfo = document.getElementById('nvsWifiInfo');
    if (nvsInfo) {
      const ssidLabel = event.ssid ? `SSID "${event.ssid}"` : 'SSID belum diisi';
      const groqLabel = event.has_groq_key ? 'Groq key tersimpan' : 'Groq key kosong';
      const tgLabel = event.has_tg_token ? 'Token Telegram tersimpan' : 'Telegram belum diisi';
      const modeLabel = event.wifi_error
        ? `Gagal (${event.wifi_error})`
        : (event.ap_mode
          ? `Mode AP (${event.ip || '192.168.4.1'})`
          : (event.ip ? `Terhubung ${event.ip}` : event.wifi_status || '--'));
      nvsInfo.textContent = `${ssidLabel} · ${modeLabel} · ${groqLabel} · ${tgLabel}`;
    }
  }

  function processSerialEvent(event) {
    if (!event || typeof event !== 'object') {
      logToSerialConsole('Pesan perangkat tidak dapat dibaca sebagai data.', 't-rose');
      return;
    }
    lastDataReceivedAt = Date.now();
    if (!['ppg', 'live_metrics', 'beat'].includes(event.type)) {
      const rawEventBox = document.getElementById('rawJsonPayloadBox');
      if (rawEventBox) rawEventBox.textContent = JSON.stringify(event, null, 2);
    }

    switch (event.type) {
      case 'ppg':
        applyPpgSample(event);
        break;
      case 'beat':
        if (event.valid && window.Heart3D) {
          if (Number.isFinite(event.bpm) && event.bpm >= 30 && event.bpm <= 200) {
            window.Heart3D.setBPM(event.bpm);
          }
          window.Heart3D.beat();
        }
        break;
      case 'live_metrics':
        applyLiveTelemetry(event);
        break;
      case 'status':
        updateDeviceStatus(event);
        break;
      case 'config':
        applyConfigEvent(event);
        break;
      case 'measurement':
        applyLiveMeasurement(event);
        break;
      case 'measurement_rejected': {
        clearLiveMetricDisplayOnly();
        currentMetrics = null;
        updatePhaseFeedback('repeat_measurement');
        const msg = event.message || 'Ulangi pengukuran (interval valid kurang dari 70%).';
        document.getElementById('aiSummaryText').innerText = 'Ulangi pengukuran. Hasil tidak disimpan.';
        document.getElementById('telePillStatus').innerText = 'Ulangi pengukuran';
        document.getElementById('telePillStatus').classList.remove('status-ok', 'status-warning');
        document.getElementById('telePillStatus').classList.add('status-bad');
        showActionFeedback(msg, 'error', 7000);
        if (window.Heart3D) {
          window.Heart3D.setBPM(0);
          window.Heart3D.setStatusMessage('Ulangi pengukuran');
        }
        break;
      }
      case 'analysis': {
        const analysis = typeof event.text === 'string'
          ? cleanAnalysisText(event.text)
          : '';
        const analysisReady = event.status === 'ready' && analysis.length > 0;
        const displayText = analysis || 'Ringkasan AI tidak tersedia (Wi-Fi/API key belum diatur).';
        lastAnalysisText = displayText;
        document.getElementById('aiSummaryText').innerText = displayText;
        document.getElementById('teleAiSummary').innerText = displayText;
        document.getElementById('telePillStatus').innerText =
          analysisReady ? 'Ringkasan selesai' : 'Hasil lokal';
        document.getElementById('telePillStatus').classList.remove('status-ok', 'status-warning', 'status-bad');
        document.getElementById('telePillStatus').classList.add(analysisReady ? 'status-ok' : 'status-warning');
        break;
      }
      case 'delivery':
        if (event.channel === 'telegram') {
          lastDeliveryStatus = event.status || 'failed';
          document.getElementById('telePillStatus').innerText =
            event.status === 'sent' ? 'Telegram terkirim' : 'Telegram gagal';
          document.getElementById('telePillStatus').classList.remove('status-ok', 'status-warning', 'status-bad');
          document.getElementById('telePillStatus').classList.add(event.status === 'sent' ? 'status-ok' : 'status-bad');
          logToSerialConsole(`Pesan Telegram: ${event.message || event.status}`, event.status === 'sent' ? 't-green' : 't-rose');
          showActionFeedback(
            event.status === 'sent'
              ? 'Laporan terkirim ke Telegram.'
              : 'Laporan gagal dikirim ke Telegram. Buka Koneksi USB / Pengaturan untuk cek.',
            event.status === 'sent' ? 'success' : 'error',
            event.status === 'sent' ? 5000 : 0
          );
        }
        break;
      case 'command_ack': {
        const timer = pendingCommandTimers.get(event.command);
        if (timer) clearTimeout(timer);
        pendingCommandTimers.delete(event.command);
        logToSerialConsole(
          `${event.ok ? 'Perintah diterima' : 'Perintah ditolak'} ${event.command || ''}: ${event.message || ''}`,
          event.ok ? 't-green' : 't-rose'
        );
        if (event.command === 'BEEP_TEST') {
          const message = event.ok
            ? (event.message || 'Uji bunyi berhasil. Dengarkan suara dari perangkat.')
            : (event.message || 'Uji bunyi gagal.');
          setInlineActionFeedback('buzzerTestStatus', message, event.ok ? 'success' : 'error');
          showActionFeedback(message, event.ok ? 'success' : 'error', event.ok ? 5000 : 0);
        } else if (event.command === 'SET_WIFI' || event.command === 'SET_API' || event.command === 'RESET_WIFI') {
          const msg = event.message || 'Pengaturan diproses ESP32.';
          setInlineActionFeedback('settingsActionStatus', msg, event.ok ? 'success' : 'error');
          showActionFeedback(msg, event.ok ? 'success' : 'error', 5000);
        } else if (event.command === 'STATUS') {
          showActionFeedback(
            event.ok
              ? 'ESP32 merespons. Informasi perangkat diperbarui.'
              : 'ESP32 menolak permintaan.',
            event.ok ? 'success' : 'error',
            event.ok ? 4000 : 0
          );
        } else if (event.command === 'CALIB_TEST') {
          const message = event.ok
            ? (event.message || 'Sensor merespons.')
            : `${event.message || 'Pemeriksaan sensor gagal.'}`;
          showActionFeedback(message, event.ok ? 'success' : 'error', event.ok ? 5000 : 0);
        }
        break;
      }
      case 'diagnostic':
        logToSerialConsole(
          `Pemeriksaan sensor: ${event.message || 'Selesai'} (IR=${event.ir ?? '--'}, RED=${event.red ?? '--'}, ${event.sample_hz ?? '--'} Hz)`,
          event.ok ? 't-green' : 't-dim'
        );
        break;
      default:
        logToSerialConsole(`Jenis pesan belum dikenal (${event.type || 'tanpa jenis'}).`, 't-dim');
    }
  }

  function processSerialLine(line) {
    const trimmed = line.trim();
    if (!trimmed) return;

    if (trimmed.startsWith('{')) {
      let eventType = null;
      try {
        const event = JSON.parse(trimmed);
        eventType = event && event.type;
        processSerialEvent(event);
      } catch (error) {
        logToSerialConsole(`Data perangkat tidak bisa dibaca: ${error.message}`, 't-rose');
      }
      if (!['ppg', 'live_metrics', 'beat'].includes(eventType)) {
        logToSerialConsole(`Data perangkat: ${trimmed}`, 't-cyan');
      }
      return;
    }

    logToSerialConsole(trimmed);
    if (trimmed.includes('FASE 1')) {
      const phaseChanged = currentDevicePhase !== 'idle';
      currentDevicePhase = 'idle';
      setWorkflowStep(1);
      if (phaseChanged) updatePhaseFeedback('idle');
    } else if (trimmed.includes('FASE 2')) {
      const phaseChanged = currentDevicePhase !== 'stabilizing';
      currentDevicePhase = 'stabilizing';
      setWorkflowStep(2);
      if (phaseChanged) updatePhaseFeedback('stabilizing', true);
    } else if (trimmed.includes('FASE 3')) {
      const phaseChanged = currentDevicePhase !== 'acquiring';
      currentDevicePhase = 'acquiring';
      setWorkflowStep(3);
      if (phaseChanged) updatePhaseFeedback('acquiring', true);
    } else if (trimmed.includes('FASE 4')) {
      const phaseChanged = currentDevicePhase !== 'calculating';
      currentDevicePhase = 'calculating';
      setWorkflowStep(4);
      if (phaseChanged) updatePhaseFeedback('calculating');
    }
    setCommandControlsEnabled(!['calculating', 'reporting'].includes(currentDevicePhase));
  }

  async function connectUsbSerial() {
    if (!('serial' in navigator)) {
      showActionFeedback(
        'Browser ini belum bisa mengakses perangkat lewat USB. Gunakan Chrome atau Edge di komputer.',
        'error',
        0
      );
      return;
    }

    if (serialPort) {
      await disconnectUsbSerial();
      return;
    }

    let port;
    let reader;
    let opened = false;
    serialDisconnectRequested = false;
    const connectButton = document.getElementById('btnSerialConnect');
    try {
      if (connectButton) {
        connectButton.textContent = 'Pilih ESP32...';
        connectButton.setAttribute('aria-busy', 'true');
      }
      showActionFeedback('Pilih ESP32 di jendela browser untuk menyambungkan.', 'info', 0);
      port = await navigator.serial.requestPort();
      await port.open({ baudRate: 115200 });
      opened = true;
      if (!port.readable || !port.writable) throw new Error('Perangkat tidak menyediakan sambungan baca/tulis.');

      if (dataSource === 'simulation') resetToDisconnected();
      clearPpgSamples();
      serialPort = port;
      serialWriter = port.writable.getWriter();
      reader = port.readable.getReader();
      serialReader = reader;
      isConnected = false;
      currentDevicePhase = null;
      lastDataReceivedAt = Date.now();
      startDataWatchdog();

      setCommandControlsEnabled(true);
      setStatusLabel('hwStatusLabel', 'Terhubung', 'ok');
      setStatusLabel('portStatusLabel', 'Terhubung', 'ok');
      setStatusLabel('wifiStatusLabel', 'Menunggu data ESP32', 'neutral');
      setStatusLabel('sensorStatusLabel', 'Menunggu data ESP32', 'neutral');
      document.getElementById('btnSerialConnect').innerText = 'Putuskan ESP32';

      if (window.Heart3D) {
        window.Heart3D.setSimulation(false);
        window.Heart3D.setConnected(true);
        window.Heart3D.setPhase('idle');
      }

      const notice = document.getElementById('disconnectedNotice');
      if (notice) notice.style.display = 'none';

      showActionFeedback('ESP32 tersambung lewat USB. Memeriksa status...', 'info', 0);
      logToSerialConsole('ESP32 tersambung lewat USB.', 't-green');
      trackPendingCommand('STATUS');
      await serialWriter.write(new TextEncoder().encode('STATUS\n'));

      const decoder = new TextDecoder();
      let buffer = '';
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        lines.forEach(processSerialLine);
      }
      buffer += decoder.decode();
      processSerialLine(buffer);
    } catch (error) {
      if (error.name === 'NotFoundError') {
        logToSerialConsole('Tidak ada perangkat yang dipilih.', 't-dim');
        showActionFeedback(
          'Pemilihan dibatalkan. Klik Sambungkan ESP32 untuk mencoba lagi.',
          'info'
        );
      } else if (!serialDisconnectRequested) {
        logToSerialConsole(`Sambungan USB gagal: ${error.message}`, 't-rose');
        showActionFeedback(
          `Sambungan USB gagal: ${error.message}. Coba kabel data lain dan tutup Serial Monitor Arduino IDE.`,
          'error',
          0
        );
      }
    } finally {
      if (reader) {
        try { reader.releaseLock(); } catch (e) {}
      }
      if (serialReader === reader) serialReader = null;
      if (serialWriter) {
        try { serialWriter.releaseLock(); } catch (e) {}
        serialWriter = null;
      }
      if (opened && port) {
        try { await port.close(); } catch (e) {}
      }
      if (serialPort === port) serialPort = null;
      const intentionalDisconnect = serialDisconnectRequested;
      serialDisconnectRequested = false;
      if (opened) markSerialDisconnected(intentionalDisconnect);
      else if (connectButton) connectButton.innerText = 'Sambungkan ESP32';
      if (connectButton) connectButton.removeAttribute('aria-busy');
    }
  }

  async function disconnectUsbSerial() {
    if (!serialReader) {
      showActionFeedback('Sambungan USB belum siap diputus.', 'info');
      return;
    }
    serialDisconnectRequested = true;
    document.getElementById('btnSerialConnect').innerText = 'Memutuskan...';
    showActionFeedback('Memutuskan sambungan USB...', 'info', 0);
    try {
      await serialReader.cancel();
      showActionFeedback('Sambungan USB diputus.', 'success');
    } catch (error) {
      logToSerialConsole(`Gagal menghentikan pembacaan USB: ${error.message}`, 't-rose');
      showActionFeedback(
        `Sambungan belum dapat dihentikan: ${error.message}.`,
        'error',
        0
      );
    }
  }

  // ==========================================================================
  // SIMULASI 100 DETIK (10s persiapan + 90s mengukur -> hitung -> selesai)
  // ==========================================================================
  let simTimer = null;
  function simulateFullWorkflow() {
    const btn = document.getElementById('btnRunSim100s');
    if (simTimer) {
      clearInterval(simTimer);
      simTimer = null;
      resetToDisconnected();
      return;
    }

    if (serialPort) {
      showDashboardNotice('Putuskan ESP32 sebelum menjalankan simulasi.');
      logToSerialConsole('Putuskan ESP32 sebelum menjalankan simulasi.', 't-dim');
      return;
    }

    resetToDisconnected();
    isConnected = true;
    dataSource = 'simulation';
    setStatusLabel('hwStatusLabel', 'SIMULASI (100 dtk)', 'warning');
    setStatusLabel('portStatusLabel', 'Tidak digunakan', 'neutral');
    setStatusLabel('wifiStatusLabel', 'Tidak diuji', 'neutral');
    setStatusLabel('sensorStatusLabel', 'Simulasi', 'warning');
    const notice = document.getElementById('disconnectedNotice');
    if (notice) notice.style.display = 'none';

    btn.innerText = 'Batalkan simulasi';
    playBuzzerTone(2400, 100, 1);
    currentDevicePhase = 'stabilizing';
    setWorkflowStep(2);
    updatePhaseFeedback('stabilizing', true);

    if (window.Heart3D) {
      window.Heart3D.setSimulation(true);
      window.Heart3D.setFinger(true);
      window.Heart3D.setBPM(0);
      window.Heart3D.setPhase('stabilizing');
    }
    logToSerialConsole('Simulasi 100 detik dimulai: tahap siapkan sensor 10 detik.', 't-cyan');

    let sec = 0;
    simTimer = setInterval(() => {
      sec++;
      if (sec === 10) {
        currentDevicePhase = 'acquiring';
        setWorkflowStep(3);
        updatePhaseFeedback('acquiring', true);
        playBuzzerTone(2400, 100, 1);
        setPreset('normal', true);
        logToSerialConsole('Simulasi: tahap mengukur 90 detik (label SIMULASI).', 't-cyan');
      } else if (sec === 98) {
        currentDevicePhase = 'calculating';
        setWorkflowStep(4);
        updatePhaseFeedback('calculating');
        if (window.Heart3D) window.Heart3D.setPhase('calculating');
        logToSerialConsole('Simulasi: tahap hitung hasil (1–2 detik).', 't-cyan');
      } else if (sec === 100) {
        currentDevicePhase = 'waiting_for_removal';
        setWorkflowStep(5);
        updatePhaseFeedback('waiting_for_removal');
        playBuzzerTone(2400, 100, 2);
        if (window.Heart3D) window.Heart3D.setPhase('waiting_for_removal');
        logToSerialConsole('Simulasi 100 detik selesai. Tidak disimpan ke riwayat asli.', 't-cyan');
        clearInterval(simTimer);
        simTimer = null;
        btn.innerText = 'Simulasi 100 detik';
      }
    }, 1000);
  }

  function setWorkflowStep(num) {
    if (!Number.isInteger(num) || num < 1 || num > 5) return;
    workflowStep = num;
    for (let i = 1; i <= 5; i++) {
      const el = document.getElementById('stepNode' + i);
      if (el) {
        el.classList.toggle('is-current', i === num);
        el.classList.toggle('is-complete', i < num);
      }
    }
    const remaining = phaseCountdownDeadline
      ? Math.max(0, phaseCountdownDeadline - Date.now())
      : 0;
    const progress = phaseCountdownDuration > 0
      ? Math.min(1, Math.max(0, 1 - remaining / phaseCountdownDuration))
      : 0;
    renderWorkflowConnectors(progress, phaseCountdownDeadline > 0);
  }

  // ==========================================================================
  // SETTINGS HELPERS (Wi-Fi NVS, API Key Paste, Mode Gelap)
  // ==========================================================================
  async function writeSerialLine(text) {
    if (!serialPort || !serialWriter) {
      throw new Error('ESP32 belum tersambung lewat USB.');
    }
    await serialWriter.write(new TextEncoder().encode(text + '\n'));
  }

  async function saveWifiSettingsToDevice() {
    const ssid = (document.getElementById('cfgWifiSsid')?.value || '').trim();
    const pass = document.getElementById('cfgWifiPass')?.value || '';
    if (!ssid) {
      const msg = 'SSID Wi-Fi tidak boleh kosong.';
      setInlineActionFeedback('settingsActionStatus', msg, 'error');
      showActionFeedback(msg, 'error');
      return;
    }
    if (!serialPort || !serialWriter) {
      const msg = 'ESP32 belum tersambung lewat USB. Jika tidak memakai USB, sambungkan ke Wi-Fi "ESP32-C3-Setting" lalu buka http://192.168.4.1.';
      setInlineActionFeedback('settingsActionStatus', msg, 'error');
      showActionFeedback(msg, 'error', 0);
      return;
    }
    try {
      trackPendingCommand('SET_WIFI');
      await writeSerialLine(JSON.stringify({ cmd: 'SET_WIFI', ssid, pass }));
      setInlineActionFeedback('settingsActionStatus', 'Mengirim Wi-Fi baru ke NVS ESP32... Perangkat akan restart otomatis.', 'info');
    } catch (error) {
      setInlineActionFeedback('settingsActionStatus', `Gagal mengirim Wi-Fi: ${error.message}`, 'error');
      showActionFeedback(`Gagal mengirim Wi-Fi: ${error.message}`, 'error');
    }
  }

  async function saveApiSettingsToDevice() {
    const groq_key = (document.getElementById('cfgGroqKey')?.value || '').trim();
    const groq_model = (document.getElementById('cfgGroqModel')?.value || '').trim();
    const tg_token = (document.getElementById('cfgTgToken')?.value || '').trim();
    const tg_chat = (document.getElementById('cfgTgChat')?.value || '').trim();

    if (!groq_key && !groq_model && !tg_token && !tg_chat) {
      setInlineActionFeedback('settingsActionStatus', 'Isi minimal satu kolom API Key atau Model sebelum menyimpan.', 'error');
      return;
    }
    if (!serialPort || !serialWriter) {
      const msg = 'ESP32 belum tersambung lewat USB. Sambungkan ESP32 atau buka portal AP http://192.168.4.1.';
      setInlineActionFeedback('settingsActionStatus', msg, 'error');
      showActionFeedback(msg, 'error');
      return;
    }
    try {
      trackPendingCommand('SET_API');
      await writeSerialLine(JSON.stringify({ cmd: 'SET_API', groq_key, groq_model, tg_token, tg_chat }));
      setInlineActionFeedback('settingsActionStatus', 'Menyimpan API Key ke NVS ESP32...', 'info');
    } catch (error) {
      setInlineActionFeedback('settingsActionStatus', `Gagal menyimpan API Key: ${error.message}`, 'error');
    }
  }

  async function resetWifiSettingsOnDevice() {
    if (!serialPort || !serialWriter) {
      showActionFeedback('Sambungkan ESP32 lewat USB, atau tahan tombol BOOT (GPIO 9) selama 3 detik.', 'info');
      return;
    }
    if (!window.confirm('Hapus SSID & Password Wi-Fi dari ESP32 lalu restart ke Mode AP ESP32-C3-Setting?')) {
      return;
    }
    await sendSerialCommand('RESET_WIFI');
  }

  async function pasteIntoField(inputId) {
    const input = document.getElementById(inputId);
    if (!input) return;
    if (!navigator.clipboard || !navigator.clipboard.readText) {
      input.focus();
      showActionFeedback('Browser membatasi akses tempel otomatis. Tekan Ctrl+V langsung pada kolom.', 'info');
      return;
    }
    try {
      const text = await navigator.clipboard.readText();
      input.value = text.trim();
      showActionFeedback('Teks berhasil ditempel ke kolom.', 'success', 2500);
    } catch (error) {
      input.focus();
      showActionFeedback('Izinkan akses clipboard atau tekan Ctrl+V langsung pada kolom.', 'info');
    }
  }

  function togglePasswordField(inputId, btn) {
    const input = document.getElementById(inputId);
    if (!input) return;
    const isPass = input.type === 'password';
    input.type = isPass ? 'text' : 'password';
    if (btn) btn.textContent = isPass ? 'Sembunyi' : 'Lihat';
  }

  // ==========================================================================
  // CONSOLE UTILITIES
  // ==========================================================================
  let autoScroll = true;
  function logToSerialConsole(msg, cls = '') {
    const b = document.getElementById('serialConsoleBody');
    if (!b) return;
    const d = new Date();
    const ts = '[' + d.toTimeString().split(' ')[0] + '.' + String(d.getMilliseconds()).padStart(3, '0') + ']';
    const div = document.createElement('div');
    const timestamp = document.createElement('span');
    timestamp.className = 't-dim';
    timestamp.textContent = ts;
    const message = document.createElement('span');
    message.className = cls;
    message.textContent = ` ${msg}`;
    div.append(timestamp, message);
    b.appendChild(div);
    if (autoScroll) b.scrollTop = b.scrollHeight;
  }

  function clearSerialConsole() {
    const b = document.getElementById('serialConsoleBody');
    if (b) b.innerHTML = '<span class="t-dim">[Catatan dihapus]</span>';
  }

  function toggleAutoScroll() {
    autoScroll = !autoScroll;
    const btn = document.getElementById('btnAutoScroll');
    if (btn) {
      btn.innerText = autoScroll ? 'Gulir ke pesan terbaru: aktif' : 'Gulir ke pesan terbaru: mati';
      btn.setAttribute('aria-pressed', String(autoScroll));
    }
  }

  function handleSerialInput(e) {
    if (e.key === 'Enter') sendSerialCommand();
  }

  async function sendSerialCommand(commandOverride) {
    const box = document.getElementById('serialInputBox');
    const command = (commandOverride || (box && box.value) || '').trim().toUpperCase();
    if (!command) return;
    if (!['STATUS', 'CALIB_TEST', 'BEEP_TEST', 'GET_CONFIG', 'RESET_WIFI'].includes(command)) {
      logToSerialConsole(`Perintah "${command}" tidak diizinkan.`, 't-rose');
      showActionFeedback('Gunakan STATUS, CALIB_TEST, BEEP_TEST, atau GET_CONFIG.', 'error');
      return;
    }
    if (['calculating', 'reporting'].includes(currentDevicePhase)) {
      logToSerialConsole(`Perintah ${command} tidak dikirim saat ESP32 sedang memproses hasil.`, 't-dim');
      showActionFeedback('Pengukuran masih berlangsung. Tunggu sampai selesai, lalu coba lagi.', 'info');
      return;
    }
    if (!serialPort || !serialWriter) {
      logToSerialConsole('ESP32 belum tersambung lewat USB.', 't-rose');
      showActionFeedback('ESP32 belum tersambung lewat USB. Klik Sambungkan ESP32 terlebih dahulu.', 'error');
      return;
    }

    try {
      if (command === 'BEEP_TEST') {
        setInlineActionFeedback('buzzerTestStatus', 'Mengirim uji bunyi ke ESP32...', 'info');
        showActionFeedback('Uji bunyi dikirim. Menunggu jawaban ESP32.', 'info', 0);
      }
      trackPendingCommand(command);
      await serialWriter.write(new TextEncoder().encode(command + '\n'));
      logToSerialConsole(`Perintah dikirim: ${command}`, 't-green');
      if (!commandOverride && box) box.value = '';
    } catch (error) {
      const timer = pendingCommandTimers.get(command);
      if (timer) clearTimeout(timer);
      pendingCommandTimers.delete(command);
      logToSerialConsole(`Perintah gagal dikirim: ${error.message}`, 't-rose');
      showActionFeedback(`Gagal mengirim ${command}: ${error.message}.`, 'error', 0);
    }
  }

  function showReportPreview() {
    if (!currentMetrics) {
      const message = 'Belum ada hasil. Sambungkan ESP32 atau coba data contoh untuk melihat ringkasan.';
      document.getElementById('teleAiSummary').innerText = message;
      document.getElementById('telePillStatus').innerText = 'Belum ada data';
      setInlineActionFeedback('reportActionStatus', message, 'error');
      showActionFeedback(message, 'error');
      return;
    }

    if (dataSource === 'device') {
      const deliveryMessage = lastDeliveryStatus === 'sent'
        ? 'Laporan terkirim ke Telegram.'
        : (lastDeliveryStatus === 'failed'
          ? 'Laporan Telegram gagal/belum diatur.'
          : 'Ringkasan lokal tersedia.');
      document.getElementById('teleAiSummary').innerText =
        lastAnalysisText ? `${lastAnalysisText}\n\n${deliveryMessage}` : deliveryMessage;
      setInlineActionFeedback('reportActionStatus', deliveryMessage, lastDeliveryStatus === 'failed' ? 'error' : 'success');
      showActionFeedback(deliveryMessage, lastDeliveryStatus === 'failed' ? 'error' : 'success', 4000);
      return;
    }

    const preview = 'Data contoh (SIMULASI), bukan hasil sensor asli dan tidak disimpan ke riwayat.';
    document.getElementById('teleAiSummary').innerText = preview;
    document.getElementById('telePillStatus').innerText = 'SIMULASI';
    setInlineActionFeedback('reportActionStatus', preview, 'info');
    showActionFeedback(preview, 'info');
  }

  async function copyJsonPayload() {
    const box = document.getElementById('rawJsonPayloadBox');
    if (!box) return;
    const btn = document.getElementById('btnCopyJson');
    if (!navigator.clipboard) {
      showActionFeedback('Fitur salin belum tersedia di konteks ini.', 'error', 0);
      return;
    }
    if (btn) {
      btn.disabled = true;
      btn.setAttribute('aria-busy', 'true');
      btn.innerText = 'Menyalin...';
    }
    try {
      await navigator.clipboard.writeText(box.innerText);
      if (btn) {
        btn.innerText = 'Tersalin';
        btn.removeAttribute('aria-busy');
        setTimeout(() => {
          btn.innerText = 'Salin data perangkat';
          btn.disabled = false;
        }, 2000);
      }
      showActionFeedback('Data perangkat berhasil disalin.', 'success');
    } catch (error) {
      if (btn) {
        btn.innerText = 'Gagal menyalin';
        btn.removeAttribute('aria-busy');
        setTimeout(() => {
          btn.innerText = 'Salin data perangkat';
          btn.disabled = false;
        }, 3000);
      }
      showActionFeedback(`Data gagal disalin: ${error.message}`, 'error', 0);
    }
  }

  function exportTelemetryCSV() {
    if (measurementHistory.length === 0) {
      const message = 'Belum ada riwayat asli untuk diekspor.';
      setMeasurementHistoryStatus(message, 'error');
      showActionFeedback(message, 'error');
      return;
    }
    let url = '';
    try {
      const escapeCsv = value => `"${String(value).replace(/"/g, '""')}"`;
      const rows = [
        ['timestamp_utc', 'source', 'BPM', 'SpO2_percent', 'RMSSD_ms', 'SDNN_ms', 'SDNN_RMSSD_ratio', 'valid_beats'],
        ...measurementHistory.map(entry => [
          entry.timestamp,
          entry.source,
          entry.bpm,
          entry.spo2,
          entry.rmssd,
          entry.sdnn,
          entry.ratio,
          entry.beats
        ])
      ];
      const csv = '\uFEFF' + rows.map(row => row.map(escapeCsv).join(',')).join('\r\n') + '\r\n';
      url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `BOM7_telemetry_${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      const message = `Unduhan tabel berisi ${measurementHistory.length} hasil asli dimulai.`;
      setMeasurementHistoryStatus(message, 'success');
      showActionFeedback(message, 'success');
    } catch (error) {
      const message = `File tabel gagal dibuat: ${error.message}`;
      setMeasurementHistoryStatus(message, 'error');
      showActionFeedback(message, 'error', 0);
    } finally {
      if (url) setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }

  window.addEventListener('load', () => {
    loadThemePreference();
    loadHeartDisplayMode();
    initOscilloscope();
    resetToDisconnected();
    loadMeasurementHistory();
    updateMeasurementFreshness();
    measurementFreshnessTimer = setInterval(updateMeasurementFreshness, 15000);
  });

  window.addEventListener('resize', () => {
    if (oscCanvas) {
      const stage = oscCanvas.parentElement;
      oscCanvas.width = stage.clientWidth;
      oscCanvas.height = stage.clientHeight;
    }
  });
