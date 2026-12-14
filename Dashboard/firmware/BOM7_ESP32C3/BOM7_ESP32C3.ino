/*
  BOM 7: AI Cardiovascular Stress & Hypoxia Analyzer
  Board: ESP32C3 Dev Module (ESP32-C3 SuperMini)
  Libraries: SparkFun MAX3010x, ArduinoJson 7
  Built-in ESP32 libraries: WiFi, WiFiClientSecure, HTTPClient, WebServer, Preferences, Wire

  Catatan hardware:
  - Wiring sesuai skema pengguna: SDA = GPIO 8, SCL = GPIO 9 (pull-up 1k ke 3V3),
    Buzzer = GPIO 3 (via NPN 2N3904), LED = GPIO 4.
  - Tombol fisik BOOT ada di GPIO 9 (bersama SCL). Tahan tombol BOOT selama 3 detik
    saat menyalakan atau saat perangkat idle untuk mereset pengaturan Wi-Fi di NVS.
*/

#include <Arduino.h>
#include <ArduinoJson.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <WebServer.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <Wire.h>
#include <driver/gpio.h>
#include <freertos/FreeRTOS.h>
#include <freertos/semphr.h>
#include <math.h>
#include <string.h>
#include <time.h>

#include "MAX30105.h"
#if defined(__has_include)
  #if __has_include("secrets.h")
    #include "secrets.h"
  #endif
#endif

#ifndef BOM_WIFI_SSID
  #define BOM_WIFI_SSID ""
#endif
#ifndef BOM_WIFI_PASS
  #define BOM_WIFI_PASS ""
#endif
#ifndef BOM_GROQ_API_KEY
  #define BOM_GROQ_API_KEY ""
#endif
#ifndef BOM_GROQ_MODEL
  #define BOM_GROQ_MODEL "llama-3.1-8b-instant"
#endif
#ifndef BOM_TELEGRAM_BOT_TOKEN
  #define BOM_TELEGRAM_BOT_TOKEN ""
#endif
#ifndef BOM_TELEGRAM_CHAT_ID
  #define BOM_TELEGRAM_CHAT_ID ""
#endif

// ===== FALLBACK CONFIGURATION FROM secrets.h =====
bool isConfiguredStr(const char* value) {
  return value && value[0] != '\0' && strncmp(value, "REPLACE_", 8) != 0;
}

bool isConfiguredString(const String& value) {
  return value.length() > 0 && !value.startsWith("REPLACE_");
}

// Public trust anchors for api.groq.com and api.telegram.org.
static const char TRUSTED_ROOTS[] = R"PEM(
-----BEGIN CERTIFICATE-----
MIICCTCCAY6gAwIBAgINAgPlwGjvYxqccpBQUjAKBggqhkjOPQQDAzBHMQswCQYD
VQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2VzIExMQzEUMBIG
A1UEAxMLR1RTIFJvb3QgUjQwHhcNMTYwNjIyMDAwMDAwWhcNMzYwNjIyMDAwMDAw
WjBHMQswCQYDVQQGEwJVUzEiMCAGA1UEChMZR29vZ2xlIFRydXN0IFNlcnZpY2Vz
IExMQzEUMBIGA1UEAxMLR1RTIFJvb3QgUjQwdjAQBgcqhkjOPQIBBgUrgQQAIgNi
AATzdHOnaItgrkO4NcWBMHtLSZ37wWHO5t5GvWvVYRg1rkDdc/eJkTBa6zzuhXyi
QHY7qca4R9gq55KRanPpsXI5nymfopjTX15YhmUPoYRlBtHci8nHc8iMai/lxKvR
HYqjQjBAMA4GA1UdDwEB/wQEAwIBhjAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQW
BBSATNbrdP9JNqPV2Py1PsVq8JQdjDAKBggqhkjOPQQDAwNpADBmAjEA6ED/g94D
9J+uHXqnLrmvT/aDHQ4thQEd0dlq7A/Cr8deVl5c1RxYIigL9zC2L7F8AjEA8GE8
p/SgguMh1YQdc4acLa/KNJvxn7kjNuK8YAOdgLOaVsjh4rsUecrNIdSUtUlD
-----END CERTIFICATE-----
-----BEGIN CERTIFICATE-----
MIIDxTCCAq2gAwIBAgIBADANBgkqhkiG9w0BAQsFADCBgzELMAkGA1UEBhMCVVMx
EDAOBgNVBAgTB0FyaXpvbmExEzARBgNVBAcTClNjb3R0c2RhbGUxGjAYBgNVBAoT
EUdvRGFkZHkuY29tLCBJbmMuMTEwLwYDVQQDEyhHbyBEYWRkeSBSb290IENlcnRp
ZmljYXRlIEF1dGhvcml0eSAtIEcyMB4XDTA5MDkwMTAwMDAwMFoXDTM3MTIzMTIz
NTk1OVowgYMxCzAJBgNVBAYTAlVTMRAwDgYDVQQIEwdBcml6b25hMRMwEQYDVQQH
EwpTY290dHNkYWxlMRowGAYDVQQKExFHb0RhZGR5LmNvbSwgSW5jLjExMC8GA1UE
AxMoR28gRGFkZHkgUm9vdCBDZXJ0aWZpY2F0ZSBBdXRob3JpdHkgLSBHMjCCASIw
DQYJKoZIhvcNAQEBBQADggEPADCCAQoCggEBAL9xYgjx+lk09xvJGKP3gElY6SKD
E6bFIEMBO4Tx5oVJnyfq9oQbTqC023CYxzIBsQU+B07u9PpPL1kwIuerGVZr4oAH
/PMWdYA5UXvl+TW2dE6pjYIT5LY/qQOD+qK+ihVqf94Lw7YZFAXK6sOoBJQ7Rnwy
DfMAZiLIjWltNowRGLfTshxgtDj6AozO091GB94KPutdfMh8+7ArU6SSYmlRJQVh
GkSBjCypQ5Yj36w6gZoOKcUcqeldHraenjAKOc7xiID7S13MMuyFYkMlNAJWJwGR
tDtwKj9useiciAF9n9T521NtYJ2/LOdYq7hfRvzOxBsDPAnrSTFcaUaz4EcCAwEA
AaNCMEAwDwYDVR0TAQH/BAUwAwEB/zAOBgNVHQ8BAf8EBAMCAQYwHQYDVR0OBBYE
FDqahQcQZyi27/a9BUFuIMGU2g/eMA0GCSqGSIb3DQEBCwUAA4IBAQCZ21151fmX
WWcDYfF+OwYxdS2hII5PZYe096acvNjpL9DbWu7PdIxztDhC2gV7+AJ1uP2lsdeu
9tfeE8tTEH6KRtGX+rcuKxGrkLAngPnon1rpN5+r5N9ss4UXnT3ZJE95kTXWXwTr
gIOrmgIttRD02JDHBHNA7XIloKmf7J6raBKZV8aPEjoJpL1E/QYVN8Gb5DKj7Tjo
2GTzLH4U/ALqn83/B2gX2yKQOC16jdFU8WnjXzPKej17CuPKf1855eJ1usV2GDPO
LPAvTK33sefOT6jEm0pUBsV/fdUID+Ic/n4XuKxe9tQWskMJDE32p2u0mYRlynqI
4uJEvlz36hz1
-----END CERTIFICATE-----
)PEM";

// ===== HARDWARE & ACQUISITION SETTINGS =====
constexpr uint8_t PIN_SDA = 8;
constexpr uint8_t PIN_SCL = 9;
constexpr uint8_t PIN_BOOT = 9;
constexpr uint8_t PIN_BUZZER = 3;
constexpr uint8_t PIN_LED = 4;

constexpr long IR_THRESHOLD = 50000;
constexpr unsigned long WAKE_MS = 1500;
constexpr unsigned long STABILIZATION_MS = 10000;  // Tahap 2: 10 detik
constexpr unsigned long ACQUISITION_MS = 90000;    // Tahap 3: 90 detik
constexpr unsigned long CALCULATING_MIN_MS = 1200; // Tahap 4: 1-2 detik
constexpr unsigned long BOOT_RESET_HOLD_MS = 3000; // Tahan BOOT 3 detik untuk reset Wi-Fi

constexpr uint16_t TARGET_SAMPLE_HZ = 200;
constexpr double SAMPLE_DT_MS = 1000.0 / TARGET_SAMPLE_HZ;  // 5.0 ms
constexpr uint32_t SAMPLE_DT_US = 5000;
constexpr uint8_t PPG_BATCH_SIZE = 5;              // 40 paket/detik -> semua 200 sampel/detik terkirim

constexpr int MAX_BEATS = 320;                     // Cukup untuk 90 detik hingga >200 BPM
constexpr int MIN_VALID_BEATS = 5;
constexpr float MIN_VALID_RATIO = 0.70f;
constexpr float IBI_MIN_MS = 330.0f;               // ~182 BPM
constexpr float IBI_MAX_MS = 2000.0f;              // 30 BPM
constexpr float IBI_MAX_DEV = 0.25f;               // ±25% dari median sekitar

constexpr unsigned long WIFI_TIMEOUT_MS = 20000;
constexpr unsigned long WIFI_RETRY_INTERVAL_MS = 30000;
constexpr unsigned long CLOCK_TIMEOUT_MS = 15000;
constexpr time_t MIN_VALID_EPOCH = 1704067200;

MAX30105 sensor;
Preferences prefs;
WebServer webServer(80);
SemaphoreHandle_t serialMutex = nullptr;

// ===== RUNTIME CONFIG (NVS Preferences) =====
String cfgSsid;
String cfgPass;
String cfgGroqKey;
String cfgGroqModel;
String cfgTgToken;
String cfgTgChat;
bool apModeActive = false;
bool webServerStarted = false;
const char* wifiState = "disconnected";
String wifiLastError = "";
unsigned long lastWifiRetryMs = 0;

enum State {
  ST_IDLE,
  ST_STABILIZING,
  ST_ACQUIRING,
  ST_CALCULATING,
  ST_WAIT_REMOVE
};

State state = ST_IDLE;
unsigned long stateStart = 0;
unsigned long fingerStart = 0;
unsigned long removeStart = 0;
bool sensorReady = false;
bool bootButtonHoldActive = false;
unsigned long bootHoldStart = 0;

uint32_t lastRedSample = 0;
uint32_t lastIrSample = 0;
unsigned long lastSampleAt = 0;
char serialCommandBuffer[512];
size_t serialCommandLength = 0;
bool serialCommandOverflow = false;

// ===== SAMPLE CLOCK & PPG STREAMING =====
uint64_t sampleClockUs = 0;
bool sampleClockSynced = false;
int32_t ppgBatchAc[PPG_BATCH_SIZE];
uint8_t ppgBatchCount = 0;
uint32_t ppgBatchT0Ms = 0;
uint32_t ppgRateCount = 0;
unsigned long ppgRateWindowStart = 0;
float measuredSampleHz = 0.0f;

// ===== SIGNAL PROCESSING, PEAK DETECTION & SPO2 BUCKETS =====
double dcRed = 0.0;
double dcIr = 0.0;

// 11-sample moving average (~55 ms at 200 Hz) to suppress noise and dicrotic ripples
constexpr uint8_t SMOOTH_N = 11;
double smoothBuf[SMOOTH_N] = {0};
double smoothSum = 0.0;
uint8_t smoothIdx = 0;
uint8_t smoothFilled = 0;

double peakY0 = 0.0, peakY1 = 0.0, peakY2 = 0.0;
double peakT0 = 0.0, peakT1 = 0.0, peakT2 = 0.0;
uint8_t peakWinCount = 0;
double peakEnv = 80.0;
double lastPeakMs = 0.0;

// Beat & IBI storage
float allIbi[MAX_BEATS];
double allBeatTimeMs[MAX_BEATS];
bool allIbiValid[MAX_BEATS];
int nAllBeats = 0;

// Live BPM (10s window) & SpO2 (5 x 1s buckets)
struct Spo2Bucket {
  double sumRed;
  double sumIr;
  double accRed;
  double accIr;
  uint32_t count;
};
constexpr uint8_t SPO2_BUCKETS = 5;
Spo2Bucket spo2Buckets[SPO2_BUCKETS];
uint8_t currentBucketIdx = 0;
unsigned long lastBucketSwitchMs = 0;
unsigned long lastLiveEmitMs = 0;
float currentLiveBpm = 0.0f;
float currentLiveSpo2 = 0.0f;

// Full Stage 3 accumulators for final Stage 4 calculation
double stage3SumRed = 0.0;
double stage3SumIr = 0.0;
double stage3AccRed = 0.0;
double stage3AccIr = 0.0;
unsigned long stage3Samples = 0;

// Deferred calculation result for Stage 4 (1-2 seconds)
bool stage4Computed = false;
bool stage4ValidResult = false;
String stage4MeasurementJson;
String stage4MetricsLine;
String stage4RejectReason;
volatile bool reportTaskRunning = false;

struct ReportTaskArgs {
  String payload;
  String metricsLine;
};

// ===== SERIAL MUTEX HELPERS =====
void serialLock() {
  if (serialMutex) xSemaphoreTake(serialMutex, portMAX_DELAY);
}

void serialUnlock() {
  if (serialMutex) xSemaphoreGive(serialMutex);
}

void printSerialLine(const String& line) {
  serialLock();
  Serial.println(line);
  serialUnlock();
}

void printJsonDoc(const JsonDocument& doc) {
  String out;
  serializeJson(doc, out);
  serialLock();
  Serial.println(out);
  serialUnlock();
}

// ===== PHASE & STATUS EVENTS =====
const char* phaseName() {
  switch (state) {
    case ST_IDLE: return "idle";
    case ST_STABILIZING: return "stabilizing";
    case ST_ACQUIRING: return "acquiring";
    case ST_CALCULATING: return "calculating";
    case ST_WAIT_REMOVE: return "waiting_for_removal";
    default: return "idle";
  }
}

void emitStatus(const char* message = nullptr, const char* phaseOverride = nullptr) {
  JsonDocument event;
  event["type"] = "status";
  event["phase"] = phaseOverride ? phaseOverride : phaseName();
  event["sensor_status"] = sensorReady ? "ready" : "error";
  event["wifi_status"] = wifiState;
  event["finger_detected"] = lastIrSample > IR_THRESHOLD;
  if (strcmp(wifiState, "connected") == 0) {
    event["ip"] = WiFi.localIP().toString();
    event["rssi"] = WiFi.RSSI();
  } else if (apModeActive) {
    event["ip"] = WiFi.softAPIP().toString();
    event["ap_ssid"] = "ESP32-C3-Setting";
  }
  if (wifiLastError.length() > 0) event["wifi_error"] = wifiLastError;
  if (message) event["message"] = message;
  printJsonDoc(event);
}

void emitCommandAck(const char* command, bool ok, const char* message) {
  JsonDocument event;
  event["type"] = "command_ack";
  event["command"] = command;
  event["ok"] = ok;
  event["message"] = message;
  printJsonDoc(event);
}

void emitConfigInfo() {
  JsonDocument event;
  event["type"] = "config";
  event["ssid"] = cfgSsid;
  event["has_password"] = cfgPass.length() > 0;
  event["has_groq_key"] = isConfiguredString(cfgGroqKey);
  event["groq_model"] = cfgGroqModel;
  event["has_tg_token"] = isConfiguredString(cfgTgToken);
  event["tg_chat"] = cfgTgChat;
  event["wifi_status"] = wifiState;
  event["ap_mode"] = apModeActive;
  event["ip"] = apModeActive ? WiFi.softAPIP().toString() : (WiFi.status() == WL_CONNECTED ? WiFi.localIP().toString() : "");
  if (wifiLastError.length() > 0) event["wifi_error"] = wifiLastError;
  printJsonDoc(event);
}

void emitDiagnostic(bool ok, const char* message) {
  JsonDocument event;
  event["type"] = "diagnostic";
  event["ok"] = ok;
  event["message"] = message;
  event["ir"] = lastIrSample;
  event["red"] = lastRedSample;
  event["finger_detected"] = lastIrSample > IR_THRESHOLD;
  event["sample_hz"] = roundf(measuredSampleHz * 10.0f) / 10.0f;
  printJsonDoc(event);
}

void emitAnalysis(const char* status, const String& text, int httpStatus = 0) {
  JsonDocument event;
  event["type"] = "analysis";
  event["status"] = status;
  event["text"] = text;
  if (httpStatus != 0) event["http_status"] = httpStatus;
  printJsonDoc(event);
}

void emitTelegramDelivery(const char* status, int httpStatus, const char* message) {
  JsonDocument event;
  event["type"] = "delivery";
  event["channel"] = "telegram";
  event["status"] = status;
  if (httpStatus != 0) event["http_status"] = httpStatus;
  event["message"] = message;
  printJsonDoc(event);
}

void emitBeatEvent(double tMs, float ibiMs, bool valid, float liveBpm) {
  JsonDocument event;
  event["type"] = "beat";
  event["t_ms"] = (uint32_t)llround(tMs);
  event["ibi_ms"] = roundf(ibiMs * 10.0f) / 10.0f;
  event["valid"] = valid;
  if (liveBpm > 0.0f) event["bpm"] = roundf(liveBpm * 10.0f) / 10.0f;
  printJsonDoc(event);
}

void emitLiveMetrics(unsigned long elapsedMs) {
  int validCount = 0;
  for (int i = 0; i < nAllBeats; i++) {
    if (allIbiValid[i]) validCount++;
  }
  JsonDocument event;
  event["type"] = "live_metrics";
  event["t_ms"] = millis();
  event["phase"] = phaseName();
  event["elapsed_sec"] = (int)(elapsedMs / 1000UL);
  event["bpm"] = currentLiveBpm > 0.0f ? (roundf(currentLiveBpm * 10.0f) / 10.0f) : 0.0f;
  event["bpm_valid"] = currentLiveBpm >= 30.0f && currentLiveBpm <= 200.0f;
  event["spo2"] = currentLiveSpo2 > 0.0f ? (roundf(currentLiveSpo2 * 10.0f) / 10.0f) : 0.0f;
  event["valid_beats"] = validCount;
  event["total_beats"] = nAllBeats;
  event["sample_hz"] = roundf(measuredSampleHz * 10.0f) / 10.0f;
  printJsonDoc(event);
}

void flushPpgBatch() {
  if (ppgBatchCount == 0) return;
  JsonDocument event;
  event["type"] = "ppg";
  event["t0"] = ppgBatchT0Ms;
  event["dt"] = (int)SAMPLE_DT_MS;
  event["f"] = (lastIrSample > IR_THRESHOLD) ? 1 : 0;
  event["ir"] = lastIrSample;
  if (measuredSampleHz > 0.0f) event["hz"] = roundf(measuredSampleHz * 10.0f) / 10.0f;
  JsonArray ac = event["ac"].to<JsonArray>();
  for (uint8_t i = 0; i < ppgBatchCount; i++) {
    ac.add(ppgBatchAc[i]);
  }
  printJsonDoc(event);
  ppgBatchCount = 0;
}

// ===== BUZZER & HARDWARE HELPERS =====
void beep(int times, int onMs) {
  for (int i = 0; i < times; i++) {
    digitalWrite(PIN_BUZZER, HIGH);
    digitalWrite(PIN_LED, HIGH);
    delay(onMs);
    digitalWrite(PIN_BUZZER, LOW);
    digitalWrite(PIN_LED, LOW);
    delay(110);
  }
}

void resetSpo2Buckets() {
  for (uint8_t i = 0; i < SPO2_BUCKETS; i++) {
    spo2Buckets[i] = {0.0, 0.0, 0.0, 0.0, 0};
  }
  currentBucketIdx = 0;
  lastBucketSwitchMs = millis();
}

void resetPeakDetector() {
  for (uint8_t i = 0; i < SMOOTH_N; i++) smoothBuf[i] = 0.0;
  smoothSum = 0.0;
  smoothIdx = 0;
  smoothFilled = 0;
  peakY0 = peakY1 = peakY2 = 0.0;
  peakT0 = peakT1 = peakT2 = 0.0;
  peakWinCount = 0;
  peakEnv = 80.0;
  lastPeakMs = 0.0;
}

void resetBeatTracking() {
  nAllBeats = 0;
  currentLiveBpm = 0.0f;
  currentLiveSpo2 = 0.0f;
  lastLiveEmitMs = millis();
  resetSpo2Buckets();
}

void resetStage3Accumulators() {
  stage3SumRed = 0.0;
  stage3SumIr = 0.0;
  stage3AccRed = 0.0;
  stage3AccIr = 0.0;
  stage3Samples = 0;
  stage4Computed = false;
  stage4ValidResult = false;
  stage4MeasurementJson = "";
  stage4MetricsLine = "";
  stage4RejectReason = "";
  resetBeatTracking();
}

void goIdle(const char* msg = "Menunggu jari pada sensor.") {
  state = ST_IDLE;
  fingerStart = 0;
  removeStart = 0;
  resetBeatTracking();
  printSerialLine("FASE 1: IDLE. Tempelkan jari ke sensor.");
  emitStatus(msg);
}

// ===== NVS PREFERENCES =====
void loadConfig() {
  prefs.begin("bom7cfg", true);
  cfgSsid = prefs.getString("ssid", "");
  cfgPass = prefs.getString("pass", "");
  cfgGroqKey = prefs.getString("groq_key", "");
  cfgGroqModel = prefs.getString("groq_model", "");
  cfgTgToken = prefs.getString("tg_token", "");
  cfgTgChat = prefs.getString("tg_chat", "");
  prefs.end();

  if (cfgSsid.length() == 0 && isConfiguredStr(BOM_WIFI_SSID)) cfgSsid = BOM_WIFI_SSID;
  if (cfgPass.length() == 0 && isConfiguredStr(BOM_WIFI_PASS)) cfgPass = BOM_WIFI_PASS;
  if (cfgGroqKey.length() == 0 && isConfiguredStr(BOM_GROQ_API_KEY)) cfgGroqKey = BOM_GROQ_API_KEY;
  if (cfgGroqModel.length() == 0 && isConfiguredStr(BOM_GROQ_MODEL)) cfgGroqModel = BOM_GROQ_MODEL;
  if (cfgGroqModel.length() == 0) cfgGroqModel = "llama-3.1-8b-instant";
  if (cfgTgToken.length() == 0 && isConfiguredStr(BOM_TELEGRAM_BOT_TOKEN)) cfgTgToken = BOM_TELEGRAM_BOT_TOKEN;
  if (cfgTgChat.length() == 0 && isConfiguredStr(BOM_TELEGRAM_CHAT_ID)) cfgTgChat = BOM_TELEGRAM_CHAT_ID;
}

void saveWifiConfig(const String& ssid, const String& pass) {
  prefs.begin("bom7cfg", false);
  prefs.putString("ssid", ssid);
  prefs.putString("pass", pass);
  prefs.end();
  cfgSsid = ssid;
  cfgPass = pass;
}

void saveApiConfig(const String& groqKey, const String& groqModel, const String& tgToken, const String& tgChat) {
  prefs.begin("bom7cfg", false);
  if (groqKey.length() > 0) {
    prefs.putString("groq_key", groqKey);
    cfgGroqKey = groqKey;
  }
  if (groqModel.length() > 0) {
    prefs.putString("groq_model", groqModel);
    cfgGroqModel = groqModel;
  }
  if (tgToken.length() > 0) {
    prefs.putString("tg_token", tgToken);
    cfgTgToken = tgToken;
  }
  if (tgChat.length() > 0) {
    prefs.putString("tg_chat", tgChat);
    cfgTgChat = tgChat;
  }
  prefs.end();
}

void clearWifiConfig() {
  prefs.begin("bom7cfg", false);
  prefs.remove("ssid");
  prefs.remove("pass");
  prefs.end();
  cfgSsid = "";
  cfgPass = "";
}

// ===== WEB PORTAL (AP MODE 192.168.4.1 & STA SETTINGS) =====
String htmlEscape(const String& src) {
  String out;
  out.reserve(src.length() + 8);
  for (size_t i = 0; i < src.length(); i++) {
    char c = src[i];
    if (c == '&') out += "&amp;";
    else if (c == '<') out += "&lt;";
    else if (c == '>') out += "&gt;";
    else if (c == '"') out += "&quot;";
    else out += c;
  }
  return out;
}

void handlePortalRoot() {
  String page = R"HTML(<!doctype html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Pengaturan ESP32-C3</title>
<style>
body{margin:0;background:#141714;color:#e4e6df;font-family:system-ui,-apple-system,sans-serif;padding:20px;line-height:1.5}
.card{max-width:460px;margin:20px auto;background:#1c201c;border:1px solid rgba(228,230,223,.14);border-radius:10px;padding:22px}
h1{margin:0 0 6px;font-size:22px}p.sub{margin:0 0 18px;color:#9da498;font-size:13px}
label{display:block;font-size:13px;font-weight:600;margin:12px 0 4px;color:#c9cec3}
input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:6px;border:1px solid rgba(228,230,223,.18);background:#242923;color:#e4e6df;font-size:14px}
button{width:100%;margin-top:18px;padding:12px;border:0;border-radius:6px;background:#8ca87a;color:#111510;font-weight:700;font-size:14px;cursor:pointer}
.sec{margin-top:18px;padding-top:14px;border-top:1px solid rgba(228,230,223,.12)}
.msg{margin-top:14px;padding:10px 12px;border-radius:6px;background:rgba(140,168,122,.15);border:1px solid rgba(140,168,122,.35);display:none;font-size:13px}
</style></head><body><div class="card">
<h1>Pengaturan ESP32-C3</h1>
<p class="sub">Mode Pengaturan Wi-Fi &amp; API Key (NVS). Gunakan Wi-Fi 2,4 GHz.</p>
<form id="f">
<label>SSID Wi-Fi Baru</label><input name="ssid" required value=")HTML";
  page += htmlEscape(cfgSsid);
  page += R"HTML(" placeholder="Nama Wi-Fi 2,4 GHz">
<label>Password Wi-Fi</label><input name="pass" type="password" placeholder="Kata sandi Wi-Fi">
<div class="sec">
<label>Groq API Key (opsional)</label><input name="groq_key" placeholder="gsk_... (kosongkan jika tidak diubah)">
<label>Model Groq</label><input name="groq_model" value=")HTML";
  page += htmlEscape(cfgGroqModel);
  page += R"HTML(" placeholder="llama-3.1-8b-instant">
<label>Telegram Bot Token (opsional)</label><input name="tg_token" placeholder="123456:ABC... (kosongkan jika tidak diubah)">
<label>Telegram Chat ID (opsional)</label><input name="tg_chat" value=")HTML";
  page += htmlEscape(cfgTgChat);
  page += R"HTML(" placeholder="ID chat angka">
</div>
<button type="submit">Simpan Pengaturan &amp; Restart</button>
</form>
<div id="msg" class="msg"></div>
<script>
document.getElementById('f').onsubmit=async e=>{
  e.preventDefault();
  const m=document.getElementById('msg');
  const fd=new FormData(e.target);
  const res=await fetch('/save',{method:'POST',body:new URLSearchParams(fd)});
  const data=await res.json();
  m.style.display='block';
  m.textContent=data.message||'Tersimpan. ESP32 sedang restart...';
};
</script></div></body></html>)HTML";
  webServer.send(200, "text/html; charset=utf-8", page);
}

void handlePortalSave() {
  String ssid = webServer.hasArg("ssid") ? webServer.arg("ssid") : "";
  String pass = webServer.hasArg("pass") ? webServer.arg("pass") : "";
  String groqKey = webServer.hasArg("groq_key") ? webServer.arg("groq_key") : "";
  String groqModel = webServer.hasArg("groq_model") ? webServer.arg("groq_model") : "";
  String tgToken = webServer.hasArg("tg_token") ? webServer.arg("tg_token") : "";
  String tgChat = webServer.hasArg("tg_chat") ? webServer.arg("tg_chat") : "";
  ssid.trim();
  groqKey.trim();
  groqModel.trim();
  tgToken.trim();
  tgChat.trim();

  if (ssid.length() == 0) {
    webServer.send(400, "application/json", "{\"ok\":false,\"message\":\"SSID tidak boleh kosong.\"}");
    return;
  }

  saveWifiConfig(ssid, pass);
  saveApiConfig(groqKey, groqModel, tgToken, tgChat);

  webServer.send(200, "application/json", "{\"ok\":true,\"message\":\"Pengaturan tersimpan ke NVS. ESP32 akan restart sekarang...\"}");
  emitStatus("Pengaturan disimpan via Portal Web. ESP32 restart...", nullptr);
  delay(800);
  ESP.restart();
}

void handlePortalStatus() {
  JsonDocument doc;
  doc["ap_mode"] = apModeActive;
  doc["wifi_status"] = wifiState;
  doc["ssid"] = cfgSsid;
  doc["ip"] = apModeActive ? WiFi.softAPIP().toString() : WiFi.localIP().toString();
  String out;
  serializeJson(doc, out);
  webServer.send(200, "application/json", out);
}

void startWebPortal() {
  if (webServerStarted) return;
  webServer.on("/", HTTP_GET, handlePortalRoot);
  webServer.on("/save", HTTP_POST, handlePortalSave);
  webServer.on("/status", HTTP_GET, handlePortalStatus);
  webServer.begin();
  webServerStarted = true;
}

void startApMode(const char* reason) {
  WiFi.disconnect(false);
  delay(100);
  WiFi.mode(cfgSsid.length() > 0 ? WIFI_AP_STA : WIFI_AP);
  WiFi.setSleep(true);
  WiFi.setTxPower(WIFI_POWER_11dBm);
  WiFi.softAP("ESP32-C3-Setting");
  if (cfgSsid.length() > 0) {
    WiFi.begin(cfgSsid.c_str(), cfgPass.c_str());
    lastWifiRetryMs = millis();
  }
  apModeActive = true;
  wifiState = "ap_mode";
  startWebPortal();
  printSerialLine(String("AP Mode aktif: ESP32-C3-Setting | IP: ") + WiFi.softAPIP().toString());
  emitStatus(reason);
}

// Forward declarations
void handleSerialCommands();

String diagnoseWifiScan(const String& targetSsid) {
  const int n = WiFi.scanNetworks(false, false);
  String result = "";
  for (int i = 0; i < n; i++) {
    if (WiFi.SSID(i) == targetSsid) {
      const int rssi = WiFi.RSSI(i);
      const int ch = WiFi.channel(i);
      const wifi_auth_mode_t enc = WiFi.encryptionType(i);
      const char* encName = "Lainnya";
      switch (enc) {
        case WIFI_AUTH_OPEN: encName = "OPEN"; break;
        case WIFI_AUTH_WEP: encName = "WEP"; break;
        case WIFI_AUTH_WPA_PSK: encName = "WPA"; break;
        case WIFI_AUTH_WPA2_PSK: encName = "WPA2"; break;
        case WIFI_AUTH_WPA_WPA2_PSK: encName = "WPA/WPA2"; break;
        case WIFI_AUTH_WPA3_PSK: encName = "WPA3 (ubah ke WPA2!)"; break;
        case WIFI_AUTH_WPA2_WPA3_PSK: encName = "WPA2/WPA3"; break;
        default: break;
      }
      result = "SSID \"" + targetSsid + "\" terdeteksi (RSSI " + String(rssi) + " dBm, ch " + String(ch) + ", " + String(encName) + ") tapi gagal tersambung.";
      break;
    }
  }
  WiFi.scanDelete();
  if (result.length() == 0) {
    result = "SSID \"" + targetSsid + "\" tidak terdeteksi di 2,4 GHz (pastikan hotspot aktif & bukan 5 GHz).";
  }
  return result;
}

void onWifiEvent(WiFiEvent_t event, WiFiEventInfo_t info) {
  if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
    const uint8_t reason = info.wifi_sta_disconnected.reason;
    wifiLastError = "Wi-Fi terputus (reason=" + String(reason) + ")";
    printSerialLine("STATUS WIFI PUTUS: reason=" + String(reason));
  }
}

void initWifiAtBoot() {
  static bool wifiEventRegistered = false;
  if (!wifiEventRegistered) {
    WiFi.onEvent(onWifiEvent);
    wifiEventRegistered = true;
  }
  WiFi.persistent(false);
  WiFi.setAutoReconnect(true);

  if (cfgSsid.length() == 0) {
    wifiLastError = "SSID Wi-Fi belum diisi.";
    printSerialLine("STATUS WIFI: " + wifiLastError);
    startApMode("SSID kosong. Mode AP ESP32-C3-Setting (192.168.4.1) aktif.");
    emitConfigInfo();
    return;
  }

  wifiLastError = "";
  printSerialLine("Menghubungkan ke Wi-Fi tersimpan (" + cfgSsid + ")...");
  wifiState = "connecting";
  emitStatus("Menghubungkan ke Wi-Fi...");
  WiFi.disconnect(true);
  delay(100);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(true);
  WiFi.setTxPower(WIFI_POWER_11dBm);
  WiFi.begin(cfgSsid.c_str(), cfgPass.c_str());

  const unsigned long startedAt = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - startedAt < WIFI_TIMEOUT_MS) {
    handleSerialCommands();
    delay(250);
  }

  if (WiFi.status() != WL_CONNECTED) {
    const wl_status_t st = WiFi.status();
    if (st == WL_CONNECT_FAILED) {
      wifiLastError = "Password Wi-Fi \"" + cfgSsid + "\" salah atau ditolak.";
    } else {
      WiFi.disconnect(false);
      delay(100);
      wifiLastError = diagnoseWifiScan(cfgSsid);
    }
    printSerialLine("STATUS WIFI GAGAL: " + wifiLastError);
    startApMode(wifiLastError.c_str());
    emitConfigInfo();
    return;
  }

  wifiLastError = "";
  apModeActive = false;
  wifiState = "connected";
  configTime(0, 0, "pool.ntp.org", "time.cloudflare.com");
  startWebPortal();
  printSerialLine("Wi-Fi tersambung. IP: " + WiFi.localIP().toString());
  emitStatus("Wi-Fi tersambung.");
}

void maintainWifiInLoop() {
  if (WiFi.status() == WL_CONNECTED) {
    if (strcmp(wifiState, "connected") != 0) {
      apModeActive = false;
      WiFi.softAPdisconnect(true);
      WiFi.mode(WIFI_STA);
      wifiState = "connected";
      wifiLastError = "";
      configTime(0, 0, "pool.ntp.org", "time.cloudflare.com");
      printSerialLine("Wi-Fi tersambung. IP: " + WiFi.localIP().toString());
      emitStatus("Wi-Fi tersambung.");
      emitConfigInfo();
    }
    return;
  }

  if (strcmp(wifiState, "connected") == 0) {
    wifiState = "disconnected";
    wifiLastError = "Koneksi Wi-Fi terputus.";
    emitStatus("Koneksi Wi-Fi terputus; mencoba menyambung ulang...");
    emitConfigInfo();
  }

  if (cfgSsid.length() > 0 && millis() - lastWifiRetryMs >= WIFI_RETRY_INTERVAL_MS) {
    lastWifiRetryMs = millis();
    WiFi.disconnect(false);
    delay(50);
    WiFi.begin(cfgSsid.c_str(), cfgPass.c_str());
  }
}

// ===== MATH HELPERS: MEDIAN, PARABOLA, IBI FILTER =====
float computeMedian(const float* arr, int count) {
  if (count <= 0) return 0.0f;
  float tmp[MAX_BEATS];
  const int n = count > MAX_BEATS ? MAX_BEATS : count;
  for (int i = 0; i < n; i++) tmp[i] = arr[i];
  for (int i = 1; i < n; i++) {
    const float key = tmp[i];
    int j = i - 1;
    while (j >= 0 && tmp[j] > key) {
      tmp[j + 1] = tmp[j];
      j--;
    }
    tmp[j + 1] = key;
  }
  if (n % 2 == 1) return tmp[n / 2];
  return 0.5f * (tmp[n / 2 - 1] + tmp[n / 2]);
}

bool evaluateIbiCandidateRealtime(float intervalMs) {
  if (intervalMs < IBI_MIN_MS || intervalMs > IBI_MAX_MS) return false;

  // Gather up to last 7 valid intervals as reference median
  float recentValid[7];
  int recentCount = 0;
  for (int i = nAllBeats - 1; i >= 0 && recentCount < 7; i--) {
    if (allIbiValid[i]) recentValid[recentCount++] = allIbi[i];
  }
  if (recentCount < 3) {
    // Fallback to last range-valid intervals before 3 valid beats exist;
    // require at least 3 samples before rejecting to avoid early lock-in on a bad beat.
    recentCount = 0;
    for (int i = nAllBeats - 1; i >= 0 && recentCount < 5; i--) {
      if (allIbi[i] >= IBI_MIN_MS && allIbi[i] <= IBI_MAX_MS) {
        recentValid[recentCount++] = allIbi[i];
      }
    }
    if (recentCount < 3) return true;
  }

  const float refMedian = computeMedian(recentValid, recentCount);
  if (refMedian <= 0.0f) return true;
  return fabsf(intervalMs - refMedian) / refMedian <= IBI_MAX_DEV;
}

float computeLiveBpmFromLast10s(double nowSampleMs) {
  float windowIbi[MAX_BEATS];
  int count = 0;
  for (int i = nAllBeats - 1; i >= 0; i--) {
    if (nowSampleMs - allBeatTimeMs[i] > 10000.0) break;
    if (allIbiValid[i]) {
      windowIbi[count++] = allIbi[i];
    }
  }
  if (count < MIN_VALID_BEATS) return 0.0f;
  const float med = computeMedian(windowIbi, count);
  if (med <= 0.0f) return 0.0f;
  const float bpm = 60000.0f / med;
  return (bpm >= 30.0f && bpm <= 200.0f) ? bpm : 0.0f;
}

float computeLiveSpo2FromBuckets() {
  double sumR = 0.0, sumI = 0.0, accR = 0.0, accI = 0.0;
  uint32_t totalN = 0;
  uint8_t activeBuckets = 0;
  for (uint8_t i = 0; i < SPO2_BUCKETS; i++) {
    if (spo2Buckets[i].count > 0) {
      sumR += spo2Buckets[i].sumRed;
      sumI += spo2Buckets[i].sumIr;
      accR += spo2Buckets[i].accRed;
      accI += spo2Buckets[i].accIr;
      totalN += spo2Buckets[i].count;
      activeBuckets++;
    }
  }
  if (activeBuckets < 4 || totalN < 200 || sumR <= 0.0 || sumI <= 0.0 || accR <= 0.0 || accI <= 0.0) {
    return 0.0f;
  }
  const double redDc = sumR / totalN;
  const double irDc = sumI / totalN;
  const double redAc = sqrt(accR / totalN);
  const double irAc = sqrt(accI / totalN);
  if (redDc <= 0.0 || irDc <= 0.0 || irAc <= 0.0) return 0.0f;
  const float r = (float)((redAc / redDc) / (irAc / irDc));
  if (!isfinite(r)) return 0.0f;
  return constrain(104.0f - 17.0f * r, 0.0f, 100.0f);
}

// ===== GROQ & TELEGRAM (BACKGROUND TASK AFTER STAGE 5) =====
bool synchronizeClockNonBlocking() {
  if (time(nullptr) >= MIN_VALID_EPOCH) return true;
  configTime(0, 0, "pool.ntp.org", "time.cloudflare.com");
  const unsigned long startedAt = millis();
  while (millis() - startedAt < CLOCK_TIMEOUT_MS) {
    if (time(nullptr) >= MIN_VALID_EPOCH) return true;
    vTaskDelay(pdMS_TO_TICKS(250));
  }
  return false;
}

String askLLM(const String& payload) {
  if (!isConfiguredString(cfgGroqKey) || !isConfiguredString(cfgGroqModel)) {
    emitAnalysis("unavailable", "Groq belum diatur di Settings.");
    return "";
  }

  WiFiClientSecure client;
  client.setCACert(TRUSTED_ROOTS);
  HTTPClient http;
  http.setTimeout(20000);
  if (!http.begin(client, "https://api.groq.com/openai/v1/chat/completions")) {
    emitAnalysis("unavailable", "Tidak dapat memulai request HTTPS ke Groq.");
    return "";
  }

  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + cfgGroqKey);

  JsonDocument request;
  request["model"] = cfgGroqModel;
  request["max_tokens"] = 1024;
  request["temperature"] = 0.2;
  if (cfgGroqModel.indexOf("gpt-oss") >= 0) {
    request["reasoning_effort"] = "low";
  }

  JsonArray messages = request["messages"].to<JsonArray>();
  JsonObject systemMessage = messages.add<JsonObject>();
  systemMessage["role"] = "system";
  systemMessage["content"] =
    "Buat ringkasan edukatif singkat dari pengukuran sensor selama 90 detik; ini bukan diagnosis medis. Gunakan hanya nilai dalam JSON. "
    "Jangan mengarang usia, gejala, atau penyebab. Gunakan Bahasa Indonesia yang alami dan langsung, maksimal 2 kalimat pendek tanpa Markdown. "
    "Angka sudah tampil terpisah di dashboard; sebut hanya temuan yang perlu diperhatikan. "
    "Acuan edukatif: perkiraan stres dari RMSSD >= 40 ms rendah/sesuai acuan, 25-39 ms sedang, <25 ms tinggi/rendah; SpO2 96-100% dalam acuan, "
    "93-95% perlu perhatian, <93% rendah; BPM 60-90 dalam acuan saat istirahat, 91-105 perlu perhatian, >105 tinggi. "
    "Jelaskan bahwa perkiraan stres HRV 90 detik bergantung durasi dan bukan diagnosis, dan SpO2 adalah perkiraan sensor optik.";

  JsonObject userMessage = messages.add<JsonObject>();
  userMessage["role"] = "user";
  userMessage["content"] = payload;

  String requestBody;
  serializeJson(request, requestBody);

  const int httpCode = http.POST(requestBody);
  const String responseBody = http.getString();
  String reply;
  String failureMessage;
  if (httpCode == 200) {
    JsonDocument response;
    if (!deserializeJson(response, responseBody)) {
      const JsonVariantConst content = response["choices"][0]["message"]["content"];
      if (content.is<const char*>()) reply = content.as<String>();
      reply.replace("*", "");
      reply.replace("__", "");
      reply.replace("`", "");
      reply.trim();
    }
    if (reply.length() == 0) failureMessage = "Respons Groq tidak berisi teks ringkasan.";
  } else {
    failureMessage = httpCode > 0
      ? String("Groq menolak request (HTTP ") + httpCode + ")."
      : "Koneksi HTTPS ke Groq gagal.";
  }
  http.end();

  if (reply.length() > 0) emitAnalysis("ready", reply, httpCode);
  else {
    printSerialLine("GROQ GAGAL: " + failureMessage);
    emitAnalysis("unavailable", failureMessage, httpCode > 0 ? httpCode : 0);
  }
  return reply;
}

bool sendTelegram(const String& text) {
  if (!isConfiguredString(cfgTgToken) || !isConfiguredString(cfgTgChat)) {
    emitTelegramDelivery("failed", 0, "Telegram belum diatur di Settings.");
    return false;
  }

  WiFiClientSecure client;
  client.setCACert(TRUSTED_ROOTS);
  HTTPClient http;
  http.setTimeout(15000);
  const String url = String("https://api.telegram.org/bot") + cfgTgToken + "/sendMessage";
  if (!http.begin(client, url)) {
    emitTelegramDelivery("failed", 0, "Tidak dapat memulai request HTTPS ke Telegram.");
    return false;
  }

  http.addHeader("Content-Type", "application/json");
  JsonDocument request;
  request["chat_id"] = cfgTgChat;
  request["text"] = text;

  String requestBody;
  serializeJson(request, requestBody);
  const int httpCode = http.POST(requestBody);
  http.end();

  emitTelegramDelivery(
    httpCode == 200 ? "sent" : "failed",
    httpCode,
    httpCode == 200 ? "Laporan berhasil dikirim." : "Telegram gagal menerima laporan."
  );
  return httpCode == 200;
}

void reportTaskFn(void* param) {
  ReportTaskArgs* args = static_cast<ReportTaskArgs*>(param);
  if (WiFi.status() == WL_CONNECTED) {
    if (synchronizeClockNonBlocking()) {
      const String analysis = askLLM(args->payload);
      if (isConfiguredString(cfgTgToken) && isConfiguredString(cfgTgChat)) {
        String message = args->metricsLine;
        if (analysis.length() > 0) message += "\n\n" + analysis;
        sendTelegram(message);
      }
    } else {
      emitAnalysis("unavailable", "Sinkronisasi waktu NTP gagal.");
    }
  } else {
    emitAnalysis("unavailable", "Wi-Fi tidak terhubung; ringkasan lokal digunakan.");
  }
  delete args;
  reportTaskRunning = false;
  vTaskDelete(nullptr);
}

// ===== STAGE 4 CALCULATION =====
void computeStage4Metrics() {
  stage4Computed = true;
  stage4ValidResult = false;

  if (nAllBeats < MIN_VALID_BEATS || stage3Samples < 2000) {
    stage4RejectReason = "Ulangi pengukuran (detak terlalu sedikit).";
    return;
  }

  // Final pass: filter each interval against 300-2000 ms & ±20% of surrounding median
  int validCount = 0;
  for (int i = 0; i < nAllBeats; i++) {
    if (allIbi[i] < IBI_MIN_MS || allIbi[i] > IBI_MAX_MS) {
      allIbiValid[i] = false;
      continue;
    }
    float neighbors[7];
    int nNeighbors = 0;
    for (int j = i - 3; j <= i + 3; j++) {
      if (j == i || j < 0 || j >= nAllBeats) continue;
      if (allIbi[j] >= IBI_MIN_MS && allIbi[j] <= IBI_MAX_MS) {
        neighbors[nNeighbors++] = allIbi[j];
      }
    }
    if (nNeighbors >= 2) {
      const float med = computeMedian(neighbors, nNeighbors);
      allIbiValid[i] = (med > 0.0f) && (fabsf(allIbi[i] - med) / med <= IBI_MAX_DEV);
    } else {
      allIbiValid[i] = true;
    }
    if (allIbiValid[i]) validCount++;
  }

  const float validRatio = (float)validCount / (float)nAllBeats;
  if (validCount < MIN_VALID_BEATS || validRatio < MIN_VALID_RATIO) {
    char buf[128];
    snprintf(buf, sizeof(buf), "Ulangi pengukuran (interval valid %.0f%% < 70%%).", validRatio * 100.0f);
    stage4RejectReason = buf;
    return;
  }

  if (stage3SumRed <= 0.0 || stage3SumIr <= 0.0 || stage3AccRed <= 0.0 || stage3AccIr <= 0.0) {
    stage4RejectReason = "Ulangi pengukuran (sinyal optik tidak valid).";
    return;
  }

  double ibiSum = 0.0;
  for (int i = 0; i < nAllBeats; i++) {
    if (allIbiValid[i]) ibiSum += allIbi[i];
  }
  const float meanIbi = (float)(ibiSum / validCount);
  const float bpm = 60000.0f / meanIbi;

  // RMSSD: ONLY compare consecutive valid intervals
  double squaredDifferences = 0.0;
  int consecutivePairs = 0;
  for (int i = 0; i < nAllBeats - 1; i++) {
    if (allIbiValid[i] && allIbiValid[i + 1]) {
      const double diff = (double)allIbi[i + 1] - (double)allIbi[i];
      squaredDifferences += diff * diff;
      consecutivePairs++;
    }
  }
  if (consecutivePairs < 2) {
    stage4RejectReason = "Ulangi pengukuran (pasangan detak berurutan kurang).";
    return;
  }
  const float rmssd = (float)sqrt(squaredDifferences / consecutivePairs);

  // SDNN across valid intervals
  double squaredDeviations = 0.0;
  for (int i = 0; i < nAllBeats; i++) {
    if (allIbiValid[i]) {
      const double dev = (double)allIbi[i] - (double)meanIbi;
      squaredDeviations += dev * dev;
    }
  }
  const float sdnn = validCount > 1 ? (float)sqrt(squaredDeviations / (validCount - 1)) : 0.0f;
  const float ratio = rmssd > 0.0f ? sdnn / rmssd : 0.0f;

  // SpO2 using existing RMS AC/DC formula
  const double redDc = stage3SumRed / stage3Samples;
  const double irDc = stage3SumIr / stage3Samples;
  const double redAc = sqrt(stage3AccRed / stage3Samples);
  const double irAc = sqrt(stage3AccIr / stage3Samples);
  if (redDc <= 0.0 || irDc <= 0.0 || irAc <= 0.0) {
    stage4RejectReason = "Ulangi pengukuran (SpO2 tidak valid).";
    return;
  }
  const float redIrRatio = (float)((redAc / redDc) / (irAc / irDc));
  float spo2 = 104.0f - 17.0f * redIrRatio;
  if (!isfinite(spo2)) {
    stage4RejectReason = "Ulangi pengukuran (SpO2 tidak valid).";
    return;
  }
  spo2 = constrain(spo2, 0.0f, 100.0f);

  const char* stressEst = rmssd >= 40.0f
    ? "Perkiraan rendah (sesuai acuan)"
    : (rmssd >= 25.0f ? "Perkiraan sedang" : "Perkiraan tinggi");

  JsonDocument measurement;
  measurement["type"] = "measurement";
  measurement["device_id"] = "ESP32C3_BIO_01";
  measurement["sampling_duration_sec"] = 90;
  measurement["valid_beats_captured"] = validCount;
  measurement["total_beats_captured"] = nAllBeats;
  measurement["rejected_beats"] = nAllBeats - validCount;
  measurement["valid_ratio_percent"] = roundf(validRatio * 1000.0f) / 10.0f;
  measurement["samples_captured"] = stage3Samples;
  measurement["sample_hz"] = roundf(measuredSampleHz * 10.0f) / 10.0f;

  JsonObject metrics = measurement["metrics"].to<JsonObject>();
  metrics["heart_rate_bpm"] = roundf(bpm * 10.0f) / 10.0f;
  metrics["spo2_percent"] = roundf(spo2 * 10.0f) / 10.0f;
  metrics["hrv_rmssd_ms"] = roundf(rmssd * 10.0f) / 10.0f;
  metrics["hrv_sdnn_ms"] = roundf(sdnn * 10.0f) / 10.0f;
  metrics["sdnn_rmssd_ratio"] = roundf(ratio * 100.0f) / 100.0f;
  metrics["stress_estimate"] = stressEst;

  JsonArray rawIbi = measurement["raw_ibi_sample_ms"].to<JsonArray>();
  int added = 0;
  for (int i = 0; i < nAllBeats && added < 7; i++) {
    if (allIbiValid[i]) {
      rawIbi.add((int)roundf(allIbi[i]));
      added++;
    }
  }

  serializeJson(measurement, stage4MeasurementJson);

  char metricsLine[160];
  snprintf(
    metricsLine,
    sizeof(metricsLine),
    "BPM %.1f | SpO2 %.1f%% | RMSSD %.1f ms | SDNN %.1f ms | Rasio %.2f | %s",
    bpm, spo2, rmssd, sdnn, ratio, stressEst
  );
  stage4MetricsLine = metricsLine;
  stage4ValidResult = true;
}

void finishStage4() {
  if (!stage4Computed) computeStage4Metrics();

  if (!stage4ValidResult) {
    JsonDocument rej;
    rej["type"] = "measurement_rejected";
    rej["message"] = stage4RejectReason;
    rej["total_beats"] = nAllBeats;
    printJsonDoc(rej);
    beep(1, 800);
    removeStart = 0;
    state = ST_WAIT_REMOVE;
    emitStatus(stage4RejectReason.c_str());
    return;
  }

  printSerialLine(stage4MeasurementJson);
  beep(2, 100);

  if (WiFi.status() == WL_CONNECTED && (isConfiguredString(cfgGroqKey) || isConfiguredString(cfgTgToken)) && !reportTaskRunning) {
    ReportTaskArgs* args = new ReportTaskArgs{stage4MeasurementJson, stage4MetricsLine};
    reportTaskRunning = true;
    if (xTaskCreate(reportTaskFn, "reportTask", 8192, args, 1, nullptr) != pdPASS) {
      delete args;
      reportTaskRunning = false;
    }
  } else if (WiFi.status() != WL_CONNECTED && (isConfiguredString(cfgGroqKey) || isConfiguredString(cfgTgToken))) {
    const String reason = wifiLastError.length() > 0
      ? wifiLastError
      : "Wi-Fi tidak terhubung.";
    printSerialLine("STATUS WIFI: " + reason + " Ringkasan AI & Telegram dilewati.");
    JsonDocument del;
    del["type"] = "delivery";
    del["channel"] = "telegram";
    del["status"] = "failed";
    del["message"] = reason + " Ringkasan AI & Telegram dilewati.";
    printJsonDoc(del);
  }

  removeStart = 0;
  state = ST_WAIT_REMOVE;
  emitStatus("Pengukuran selesai. Hasil dibekukan. Lepas jari untuk mengulang.");
}

// ===== SAMPLE PROCESSING (200 Hz) =====
void processBeatAndBuckets(uint32_t red, uint32_t ir, double sampleTimeMs) {
  const double redAcVal = (double)red - dcRed;
  const double irAcVal = (double)ir - dcIr;

  // Update rolling 5x1s SpO2 buckets
  Spo2Bucket& b = spo2Buckets[currentBucketIdx];
  b.sumRed += red;
  b.sumIr += ir;
  b.accRed += redAcVal * redAcVal;
  b.accIr += irAcVal * irAcVal;
  b.count++;

  if (millis() - lastBucketSwitchMs >= 1000UL) {
    lastBucketSwitchMs += 1000UL;
    currentBucketIdx = (currentBucketIdx + 1) % SPO2_BUCKETS;
    spo2Buckets[currentBucketIdx] = {0.0, 0.0, 0.0, 0.0, 0};
  }

  // Smooth -(ir - dcIr) for systolic pulse peak detection
  const double pulseRaw = -irAcVal;
  smoothSum -= smoothBuf[smoothIdx];
  smoothBuf[smoothIdx] = pulseRaw;
  smoothSum += pulseRaw;
  smoothIdx = (smoothIdx + 1) % SMOOTH_N;
  if (smoothFilled < SMOOTH_N) smoothFilled++;
  const double smoothed = smoothSum / smoothFilled;

  peakY0 = peakY1; peakT0 = peakT1;
  peakY1 = peakY2; peakT1 = peakT2;
  peakY2 = smoothed; peakT2 = sampleTimeMs;
  if (peakWinCount < 3) {
    peakWinCount++;
    return;
  }

  peakEnv *= 0.9988;
  const double threshold = peakEnv * 0.50 > 30.0 ? peakEnv * 0.50 : 30.0;

  if (peakY1 > peakY0 && peakY1 >= peakY2 && peakY1 > threshold) {
    if (peakY1 > peakEnv) peakEnv = peakY1;
    else peakEnv = 0.85 * peakEnv + 0.15 * peakY1;

    // Parabolic interpolation on (peakY0, peakY1, peakY2)
    const double denom = peakY0 - 2.0 * peakY1 + peakY2;
    double delta = 0.0;
    if (denom < -1e-6) {
      delta = 0.5 * (peakY0 - peakY2) / denom;
      if (delta < -0.5) delta = -0.5;
      if (delta > 0.5) delta = 0.5;
    }
    const double exactPeakMs = peakT1 + delta * SAMPLE_DT_MS;

    if (lastPeakMs == 0.0) {
      lastPeakMs = exactPeakMs;
    } else {
      const double diffMs = exactPeakMs - lastPeakMs;
      if (diffMs >= 350.0) {
        lastPeakMs = exactPeakMs;
        const float ibiMs = (float)diffMs;
        const bool valid = evaluateIbiCandidateRealtime(ibiMs);
        if (nAllBeats < MAX_BEATS) {
          allIbi[nAllBeats] = ibiMs;
          allBeatTimeMs[nAllBeats] = exactPeakMs;
          allIbiValid[nAllBeats] = valid;
          nAllBeats++;
        } else if (state == ST_WAIT_REMOVE) {
          // Shift window in Stage 5 so Mode A keeps beating indefinitely
          memmove(allIbi, allIbi + 1, (MAX_BEATS - 1) * sizeof(float));
          memmove(allBeatTimeMs, allBeatTimeMs + 1, (MAX_BEATS - 1) * sizeof(double));
          memmove(allIbiValid, allIbiValid + 1, (MAX_BEATS - 1) * sizeof(bool));
          allIbi[MAX_BEATS - 1] = ibiMs;
          allBeatTimeMs[MAX_BEATS - 1] = exactPeakMs;
          allIbiValid[MAX_BEATS - 1] = valid;
        }
        currentLiveBpm = computeLiveBpmFromLast10s(exactPeakMs);
        emitBeatEvent(exactPeakMs, ibiMs, valid, currentLiveBpm);
      }
    }
  }
}

void handleSample(uint32_t red, uint32_t ir, double sampleTimeMs) {
  // Update DC filters (tau ~1.0s at 200 Hz)
  if (dcRed == 0.0) dcRed = red;
  else dcRed = 0.995 * dcRed + 0.005 * red;

  if (dcIr == 0.0) dcIr = ir;
  else dcIr = 0.995 * dcIr + 0.005 * ir;

  const int32_t irAc = (int32_t)llround((double)ir - dcIr);

  // Batch every 5 samples (40 Hz packets -> full 200 Hz data to browser)
  if (ppgBatchCount == 0) ppgBatchT0Ms = (uint32_t)llround(sampleTimeMs);
  ppgBatchAc[ppgBatchCount++] = irAc;
  if (ppgBatchCount >= PPG_BATCH_SIZE) {
    flushPpgBatch();
  }

  switch (state) {
    case ST_IDLE:
      if (ir > IR_THRESHOLD) {
        if (fingerStart == 0) {
          fingerStart = millis();
        } else if (millis() - fingerStart >= WAKE_MS) {
          beep(1, 100);
          dcRed = red;
          dcIr = ir;
          resetPeakDetector();
          resetBeatTracking();
          state = ST_STABILIZING;
          stateStart = millis();
          printSerialLine("FASE 2: STABILISASI (10 detik)");
          emitStatus("Jari terdeteksi; menyiapkan sensor (10 detik).");
        }
      } else {
        fingerStart = 0;
      }
      break;

    case ST_STABILIZING:
      if (ir < IR_THRESHOLD) {
        beep(1, 800);
        goIdle("Jari terlepas saat persiapan sensor.");
        break;
      }
      // Discard stage 2 data for final HRV, just warm up DC filter & countdown
      if (millis() - stateStart >= STABILIZATION_MS) {
        resetStage3Accumulators();
        resetPeakDetector();
        resetBeatTracking();
        state = ST_ACQUIRING;
        stateStart = millis();
        printSerialLine("FASE 3: AKUISISI (90 detik)");
        emitStatus("Persiapan selesai; mengukur 90 detik.");
      }
      break;

    case ST_ACQUIRING:
      if (ir < IR_THRESHOLD) {
        beep(1, 800);
        goIdle("Jari terlepas di tengah pengukuran.");
        break;
      }

      stage3AccRed += ((double)red - dcRed) * ((double)red - dcRed);
      stage3AccIr += ((double)ir - dcIr) * ((double)ir - dcIr);
      stage3SumRed += red;
      stage3SumIr += ir;
      stage3Samples++;

      processBeatAndBuckets(red, ir, sampleTimeMs);

      if (millis() - lastLiveEmitMs >= 1000UL) {
        lastLiveEmitMs += 1000UL;
        currentLiveBpm = computeLiveBpmFromLast10s(sampleTimeMs);
        currentLiveSpo2 = computeLiveSpo2FromBuckets();
        emitLiveMetrics(millis() - stateStart);
      }

      if (millis() - stateStart >= ACQUISITION_MS) {
        state = ST_CALCULATING;
        stateStart = millis();
        printSerialLine("FASE 4: KALKULASI");
        emitStatus("Pengukuran selesai; menghitung hasil...");
        computeStage4Metrics();
      }
      break;

    case ST_CALCULATING:
      // Wait 1-2s smoothly while still draining FIFO so samples never drop
      if (millis() - stateStart >= CALCULATING_MIN_MS) {
        finishStage4();
      }
      break;

    case ST_WAIT_REMOVE:
      if (ir < IR_THRESHOLD) {
        if (removeStart == 0) {
          removeStart = millis();
        } else if (millis() - removeStart >= 1500UL) {
          goIdle("Jari dilepas; siap untuk pengukuran berikutnya.");
        }
      } else {
        removeStart = 0;
        // Mode A: keep detecting live beats while finger remains attached after Stage 5
        processBeatAndBuckets(red, ir, sampleTimeMs);
        if (millis() - lastLiveEmitMs >= 1000UL) {
          lastLiveEmitMs += 1000UL;
          currentLiveBpm = computeLiveBpmFromLast10s(sampleTimeMs);
          currentLiveSpo2 = computeLiveSpo2FromBuckets();
          emitLiveMetrics(ACQUISITION_MS);
        }
      }
      break;
  }
}

// ===== SERIAL COMMANDS =====
void processSerialCommand(const char* rawCommand) {
  String line(rawCommand);
  line.trim();
  if (line.length() == 0) return;

  if (line.startsWith("{")) {
    JsonDocument doc;
    if (deserializeJson(doc, line)) {
      emitCommandAck("JSON", false, "Format JSON perintah tidak valid.");
      return;
    }
    const char* cmd = doc["cmd"] | "";
    if (strcmp(cmd, "SET_WIFI") == 0) {
      String ssid = doc["ssid"] | "";
      String pass = doc["pass"] | "";
      ssid.trim();
      if (ssid.length() == 0) {
        emitCommandAck("SET_WIFI", false, "SSID Wi-Fi tidak boleh kosong.");
        return;
      }
      saveWifiConfig(ssid, pass);
      emitCommandAck("SET_WIFI", true, "Wi-Fi tersimpan ke NVS. ESP32 restart...");
      delay(400);
      ESP.restart();
      return;
    }
    if (strcmp(cmd, "SET_API") == 0) {
      String groqKey = doc["groq_key"] | "";
      String groqModel = doc["groq_model"] | "";
      String tgToken = doc["tg_token"] | "";
      String tgChat = doc["tg_chat"] | "";
      groqKey.trim();
      groqModel.trim();
      tgToken.trim();
      tgChat.trim();
      saveApiConfig(groqKey, groqModel, tgToken, tgChat);
      emitCommandAck("SET_API", true, "API Key tersimpan ke NVS ESP32.");
      emitConfigInfo();
      return;
    }
    emitCommandAck("JSON", false, "Perintah JSON tidak dikenal.");
    return;
  }

  String upper = line;
  upper.toUpperCase();

  if (upper == "STATUS") {
    emitCommandAck("STATUS", true, "Status perangkat dikirim.");
    emitStatus("Status diminta dashboard.");
    emitConfigInfo();
    return;
  }

  if (upper == "GET_CONFIG") {
    emitCommandAck("GET_CONFIG", true, "Konfigurasi NVS dikirim.");
    emitConfigInfo();
    return;
  }

  if (upper == "RESET_WIFI") {
    clearWifiConfig();
    emitCommandAck("RESET_WIFI", true, "Pengaturan Wi-Fi dihapus. ESP32 restart ke mode AP...");
    delay(400);
    ESP.restart();
    return;
  }

  if (upper == "CALIB_TEST") {
    const bool sampleFresh = lastSampleAt > 0 && millis() - lastSampleAt <= 1000;
    const bool ok = sensorReady && sampleFresh;
    const char* msg = !sensorReady
      ? "Sensor belum siap."
      : (!sampleFresh ? "Sampel sensor belum tersedia atau kedaluwarsa." : "Sampel sensor 200 Hz aktif.");
    emitDiagnostic(ok, msg);
    emitCommandAck("CALIB_TEST", ok, msg);
    return;
  }

  if (upper == "BEEP_TEST") {
    if (state == ST_STABILIZING || state == ST_ACQUIRING || state == ST_CALCULATING) {
      emitCommandAck("BEEP_TEST", false, "Uji buzzer ditolak saat pengukuran berlangsung.");
      return;
    }
    beep(1, 100);
    emitCommandAck("BEEP_TEST", true, "Buzzer perangkat berbunyi satu kali.");
    return;
  }

  emitCommandAck("UNKNOWN", false, "Perintah tidak dikenal.");
}

void handleSerialCommands() {
  while (Serial.available() > 0) {
    const char incoming = static_cast<char>(Serial.read());
    if (incoming == '\r') continue;

    if (incoming == '\n') {
      if (serialCommandOverflow) {
        emitCommandAck("INVALID", false, "Perintah terlalu panjang.");
      } else {
        serialCommandBuffer[serialCommandLength] = '\0';
        processSerialCommand(serialCommandBuffer);
      }
      serialCommandLength = 0;
      serialCommandOverflow = false;
      continue;
    }

    if (serialCommandOverflow) continue;
    if (serialCommandLength < sizeof(serialCommandBuffer) - 1) {
      serialCommandBuffer[serialCommandLength++] = incoming;
    } else {
      serialCommandOverflow = true;
    }
  }
}

// ===== BOOT BUTTON (GPIO 9) 3-SECOND WIFI RESET =====
void checkBootResetAtStartup() {
  pinMode(PIN_SDA, INPUT_PULLUP);
  pinMode(PIN_BOOT, INPUT_PULLUP);
  delay(20);

  // Jika SDA juga LOW saat idle, kemungkinan 3V3/GND MAX30102 bermasalah (bukan tombol BOOT)
  if (digitalRead(PIN_BOOT) == LOW && digitalRead(PIN_SDA) == LOW) {
    printSerialLine("PERINGATAN: Jalur SDA (GPIO 8) dan SCL (GPIO 9) keduanya LOW saat start. Cek kabel 3V3/GND/SDA/SCL MAX30102.");
    return;
  }

  if (digitalRead(PIN_BOOT) == LOW) {
    const unsigned long t0 = millis();
    while (digitalRead(PIN_BOOT) == LOW && digitalRead(PIN_SDA) == HIGH) {
      if (millis() - t0 >= BOOT_RESET_HOLD_MS) {
        clearWifiConfig();
        beep(2, 150);
        printSerialLine("BOOT ditahan 3 detik: pengaturan Wi-Fi direset.");
        break;
      }
      delay(20);
    }
  }
}

void checkBootResetInLoop() {
  // GPIO 9 is shared with I2C SCL (1k pull-up). When I2C is idle after sensor.check(),
  // SCL rests HIGH unless the physical BOOT button is held to GND.
  if (gpio_get_level(static_cast<gpio_num_t>(PIN_BOOT)) == 0
      && gpio_get_level(static_cast<gpio_num_t>(PIN_SDA)) == 1) {
    if (!bootButtonHoldActive) {
      bootButtonHoldActive = true;
      bootHoldStart = millis();
    } else if (millis() - bootHoldStart >= BOOT_RESET_HOLD_MS) {
      clearWifiConfig();
      emitStatus("Tombol BOOT ditahan 3 detik. Wi-Fi direset, restart...", nullptr);
      beep(2, 150);
      delay(400);
      ESP.restart();
    }
  } else {
    if (bootButtonHoldActive) {
      bootButtonHoldActive = false;
      bootHoldStart = 0;
      if (sensorReady) sensor.clearFIFO();
    }
  }
}

bool initMax30102Sensor() {
  Wire.begin(PIN_SDA, PIN_SCL);
  Wire.setClock(400000);
  if (sensor.begin(Wire, I2C_SPEED_FAST)) {
    Wire.setClock(400000);
    sensor.setup(60, 2, 2, 400, 411, 4096);
    sensor.clearFIFO();
    return true;
  }
  // Coba fallback 100 kHz jika jalur pull-up/kabel terlalu lemah untuk 400 kHz
  Wire.setClock(100000);
  if (sensor.begin(Wire, I2C_SPEED_STANDARD)) {
    Wire.setClock(100000);
    sensor.setup(60, 2, 2, 400, 411, 4096);
    sensor.clearFIFO();
    printSerialLine("PERINGATAN: MAX30102 hanya merespons di I2C 100 kHz (periksa resistor pull-up 1k dan kabel SDA/SCL agar kuat di 400 kHz).");
    return true;
  }
  return false;
}

// ===== SETUP & LOOP =====
void setup() {
  Serial.begin(115200);
  delay(1200);
  serialMutex = xSemaphoreCreateMutex();

  pinMode(PIN_BUZZER, OUTPUT);
  pinMode(PIN_LED, OUTPUT);
  digitalWrite(PIN_BUZZER, LOW);
  digitalWrite(PIN_LED, LOW);

  loadConfig();
  checkBootResetAtStartup();

  pinMode(PIN_SDA, INPUT_PULLUP);
  pinMode(PIN_SCL, INPUT_PULLUP);

  sensorReady = initMax30102Sensor();
  ppgRateWindowStart = millis();

  initWifiAtBoot();

  if (!sensorReady) {
    printSerialLine("Sensor MAX30102 tidak ditemukan. Cek wiring (VIN->3V3, GND->GND, SDA->GPIO8, SCL->GPIO9, pull-up 1k).");
    emitStatus("Sensor MAX30102 tidak ditemukan. Cek wiring.", "idle");
    emitConfigInfo();
    beep(3, 100);
    return;
  }

  printSerialLine("FASE 1: IDLE. Tempelkan jari ke sensor.");
  emitStatus("Sensor 200 Hz siap; tempelkan jari.", "idle");
  emitConfigInfo();
}

void loop() {
  handleSerialCommands();
  maintainWifiInLoop();
  if (webServerStarted) webServer.handleClient();

  checkBootResetInLoop();
  if (bootButtonHoldActive) {
    delay(20);
    return;
  }

  if (!sensorReady) {
    static unsigned long lastRetryMs = 0;
    if (millis() - lastRetryMs >= 2500UL) {
      lastRetryMs = millis();
      if (initMax30102Sensor()) {
        sensorReady = true;
        printSerialLine("FASE 1: IDLE. Sensor MAX30102 terdeteksi! Tempelkan jari.");
        emitStatus("Sensor 200 Hz siap; tempelkan jari.", "idle");
      } else {
        beep(3, 100);
        emitStatus("Sensor MAX30102 tidak ditemukan. Cek wiring.", "idle");
      }
    }
    delay(20);
    return;
  }

  sensor.check();
  const int avail = sensor.available();
  if (avail > 0) {
    const uint64_t nowUs = (uint64_t)micros();
    if (!sampleClockSynced || (int64_t)(nowUs - sampleClockUs) > 500000LL || (int64_t)(sampleClockUs - nowUs) > 500000LL) {
      sampleClockUs = nowUs - (uint64_t)avail * SAMPLE_DT_US;
      sampleClockSynced = true;
    }

    while (sensor.available()) {
      const uint32_t red = sensor.getFIFORed();
      const uint32_t ir = sensor.getFIFOIR();
      sensor.nextSample();

      sampleClockUs += SAMPLE_DT_US;
      const double sampleTimeMs = (double)sampleClockUs / 1000.0;

      lastRedSample = red;
      lastIrSample = ir;
      lastSampleAt = millis();

      ppgRateCount++;
      const unsigned long rateElapsed = millis() - ppgRateWindowStart;
      if (rateElapsed >= 1000UL) {
        measuredSampleHz = (float)ppgRateCount * 1000.0f / (float)rateElapsed;
        ppgRateCount = 0;
        ppgRateWindowStart = millis();
      }

      handleSample(red, ir, sampleTimeMs);
    }
  }

  handleSerialCommands();
}
