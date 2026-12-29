/*
 * AeroSense v2 | ESP32 DevKitC V4 | Wokwi | sketch.ino
 * Educational simulation only. All limits are demo settings. No aircraft control.
 *
 * Libraries (Wokwi Library Manager)
 *   Adafruit GFX Library, Adafruit SSD1306, Adafruit BusIO,
 *   Adafruit BMP085 Library, Adafruit Unified Sensor, DHT sensor library for ESPx,
 *   WebSockets by Markus Sattler (Links2004, tested with 2.7.2).
 *
 * Start the simulation. The OLED, probes, servo, alarm and SD log work offline.
 * Serial Monitor at 115200 baud, line ending LF. Send one command per line.
 *   sensors  Read the four DHT22 sliders. Only the rear pair is co-located.
 *   ramp     Run the ground heat and recovery demo at 15x, using the 24 C band.
 *   drift    Apply a rising bias to rear A only.
 *   common   Give both rear probes the same bias. Agreement cannot detect it.
 *   gap      Interrupt rear measurements for 90 simulated seconds.
 *   spike    Inject one 2-second spike without confirming a sustained event.
 *   pid      Close the loop on a simulated thermal model. Toggle load with action.
 *   phase    Change the demo limits in sensors mode and start a fresh run.
 *   next     Cycle modes. The three physical buttons map to phase, next and action.
 *   action   Mark cooling during a confirmed rear high in sensors mode, then lower
 *            both rear sliders. The simulated servo cannot move Wokwi sliders.
 *   net      Report this boot's network stage, sends and acknowledgements without any keys.
 *   reset    Restart this run. Other commands are mute, json and help.
 *
 * Start Simulation publishes the four DHT22 sliders in sensors mode.
 * Set websocketToken only in a private copy with a fresh simulator-only key.
 * All seven modes stream to the dashboard. After the final accelerated
 * sample at 20:00 the next capture returns to the DHT22 sliders.
 * Leave websocketToken empty in shared code. For serial provisioning, enter one
 * command per boot with a fresh, write-only device token, without brackets.
 *   legacy <token>   /api/ws            Front probe only, sensors mode only.
 *   v2 <token>       /api/aerosense/ws  All channels. Requires the v2 receiver.
 * Use 32-128 letters, digits, hyphens or underscores. Never use production secrets.
 * WSS requires a valid server certificate, successful time sync and AUTH_OK.
 * The network queue holds only the latest sample. The CSV is a session log.
 * Peripheral and receiver tests use mocks. Live Wokwi and server operation unverified.
 */
#include <atomic>
#include <initializer_list>
#include <Arduino.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <string.h>
#include <stdarg.h>
#include <time.h>
#include <Wire.h>
#include <SPI.h>
#include <SD.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <WebSocketsClient.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <Adafruit_BMP085.h>
#include <DHTesp.h>
#include <esp_arduino_version.h>
#include <esp_system.h>
#include <freertos/FreeRTOS.h>
#include <freertos/task.h>
#include <freertos/queue.h>

static const char HOST[] = "aerospace-cabin-environment-monitor-zeta.vercel.app";
static const char PATH_WS[] = "/api/ws";
static const char PATH_V2[] = "/api/aerosense/ws";

// Four-probe WSS only. This must match AERO_DEVICE_TOKEN on the target deployment.
// Leave empty in Git and shared Wokwi projects. Type "v2 <token>" at runtime.
// A nonempty private value starts v2 automatically. Never put the reader token here.
const char* websocketToken = "";  // Use a NEW token. The old one was shared publicly.

static const int DHT_PINS[4] = {15, 25, 27, 26};  // front, middle, rear A and colocated rear B
static const int LED = 2, PIEZO = 4, TRIM = 33, SURFACE = 34, SD_CS = 13;
static const int BTN_PHASE = 32, BTN_MODE = 14, BTN_ACTION = 16;
static const int PERIOD_MS = 2000;
static const float SPLIT_C = 2.5f, SPLIT_RH = 10.0f;
static const char *const MODES[] = {"sensors", "ramp", "drift", "common", "gap", "spike", "pid"};
static const char *const NAMES[] = {"front", "mid", "rearA", "rearB"};
static const char *const LABELS[] = {"F ", "M ", "RA", "RB"};
// These illustrative phase bands are editable project assumptions, not regulations.
struct Profile {
  const char *name;
  float low, high, rhLow, rhHigh, altLow, altHigh, target;
};
static const Profile PHASES[] = {{"GROUND", 18, 24, 15, 60, -1500, 5000, 22},
                                 {"BOARD", 18, 25, 15, 65, -1500, 5000, 22},
                                 {"CLIMB", 18, 24, 10, 60, -1500, 8500, 22},
                                 {"CRUISE", 19, 24, 5, 45, 3000, 8500, 22},
                                 {"DESCENT", 18, 24, 10, 60, -1500, 8500, 22}};
enum Mode { MANUAL, RAMP, DRIFT, COMMON, GAP, SPIKE_TEST, PID_TEST };

struct Probe {
  float t = NAN, h = NAN, dew = NAN;
  bool valid = false;
  void set(float temp, float rh) {
    valid = isfinite(temp) && isfinite(rh) && temp >= -40 && temp <= 80 && rh >= 0 && rh <= 100;
    t = valid ? temp : NAN;
    h = valid ? rh : NAN;
    dew = NAN;
    if (valid && h > 0) {
      float a = logf(h / 100.f) + 17.625f * t / (243.04f + t);
      dew = 243.04f * a / (17.625f - a);
    }
  }
};
// One active rear event at a time. Summary times describe the first event per run.
struct Monitor {
  Probe q[4];
  const Profile *p = &PHASES[0];
  int phase = 0, mode = 0, sec = -2;
  int firstWatch = -1, firstHigh = -1, confirmed = -1, cleared = -1, ttb = -1, peakAt = -1;
  int highStart = -1, clearStart = -1, lastPair = -1, aboveSec = 0, unknownSec = 0;
  int coolingAt = -1, returned = -1;
  bool event = false, wasAbove = false, wasUnknown = false, coolingGap = false, load = false;
  float history[61] = {};
  int count = 0;
  float surface = 20, pa = NAN, alt = NAN, margin = NAN, rate = NAN, peak = NAN;
  float angle = 0, plant = 22, integral = 0, lastError = 0;
  bool pidInit = false, validPair = false, split = false, rhSplit = false, stale = false;
  bool high = false, low = false, rhWarn = false, missing = false, pressureFlag = false;
  const char *state = "WAITING";
  void reset(int m, int ph) {
    *this = Monitor();
    mode = m;
    phase = ph;
    p = &PHASES[ph];
    load = m == PID_TEST;
  }
  bool replay() const { return mode >= RAMP && mode <= SPIKE_TEST; }
  void markCooling() {
    if (coolingAt < 0 && sec >= 0) {
      coolingAt = sec;
      coolingGap = !validPair || !event;
    }
  }
  void control(float rear) {
    // Hot trim only. More opening raises the model supply temperature.
    if (!validPair || !isfinite(rear)) {
      angle = 0;
      integral = 0;
      pidInit = false;
      return;
    }
    const float e = p->target - rear;
    const float d = pidInit ? (e - lastError) / 2.f : 0.f;
    const float next = fmaxf(-25, fminf(25, integral + e * 2));
    const float raw = 30 + 17 * e + 0.42f * next + 4 * d;
    if ((raw >= 0 && raw <= 90) || (raw > 90 && e < 0) || (raw < 0 && e > 0)) integral = next;
    angle = fminf(90, fmaxf(0, 30 + 17 * e + 0.42f * integral + 4 * d));
    lastError = e;
    pidInit = true;
  }
  void scenario(int s) {
    if (mode == MANUAL) return;
    q[0].set(22, 45);
    q[1].set(22, 45);
    if (mode == PID_TEST) {
      // Lumped rear air model. Cold base + hot trim + external load. No DHT feedback.
      if (s > 0) plant += 2.f / 44.f * (18.f + 12.f * angle / 90.f + (load ? 9.f : 0.f) - plant);
      q[2].set(plant, 45);
      q[3].set(plant, 45);
      return;
    }
    if (mode == GAP && s >= 540 && s < 630) {
      q[2].set(NAN, NAN);
      q[3].set(NAN, NAN);
      return;
    }
    const float minutes = s / 60.f;
    const float delta = fmaxf(0, fminf(fminf(.4f * minutes, 4.f), 4.f - .5f * (minutes - 12.f)));
    const float t =
        mode == SPIKE_TEST ? (s == 600 ? 32 : 22) : roundf(10.f * (22.f + delta)) / 10.f;
    // RH is a separate imposed moisture profile in the warming scenario.
    float h = (mode == RAMP || mode == GAP) ? roundf(10.f * (45.f + 3 * delta)) / 10.f : 45.f;
    q[2].set(t, h);
    q[3].set(mode == DRIFT ? 22 : t, h);
  }
  void step(int s) {
    const int elapsed = sec < 0 ? 0 : s - sec;
    const bool gap = elapsed > 2;
    if (gap) {
      highStart = clearStart = -1;
      count = 0;
      pidInit = false;
      integral = 0;
      unknownSec += elapsed - 2;
      if (coolingAt >= 0 && returned < 0) coolingGap = true;
    }
    if (wasAbove) aboveSec += elapsed > 2 ? 2 : elapsed;
    if (wasUnknown) unknownSec += elapsed > 2 ? 2 : elapsed;
    sec = s;
    scenario(s);
    high = low = rhWarn = missing = false;
    for (int i = 0; i < 4; i++) {
      if (!q[i].valid) {
        missing = true;
        continue;
      }
      high |= q[i].t > p->high;
      low |= q[i].t < p->low;
      rhWarn |= (q[i].h < p->rhLow || q[i].h > p->rhHigh);
    }
    const Probe &a = q[2], &b = q[3];
    const bool pair = a.valid && b.valid;
    if (pair) lastPair = s;
    stale = !pair && s - (lastPair < 0 ? 0 : lastPair) >= 6;
    split = pair && fabsf(a.t - b.t) > SPLIT_C;
    rhSplit = pair && fabsf(a.h - b.h) > SPLIT_RH;
    validPair = pair && !split;
    const float avg = validPair ? (a.t + b.t) * .5f : NAN;
    const bool anyHigh = (a.valid && a.t > p->high) || (b.valid && b.t > p->high);
    const bool both = validPair && fminf(a.t, b.t) > p->high;
    wasAbove = both;
    wasUnknown = !validPair;
    if (anyHigh && firstHigh < 0) firstHigh = s;
    if (validPair && (!isfinite(peak) || avg > peak)) {
      peak = avg;
      peakAt = s;
    }
    margin = NAN;
    if (validPair && !rhSplit && isfinite(a.dew) && isfinite(b.dew) && surface >= 0 &&
        surface <= 40)
      margin = surface - fmaxf(a.dew, b.dew);
    if (!isfinite(pa) || pa < 30000 || pa > 110000) pa = NAN;
    alt = isfinite(pa) ? 145366.45f * (1 - powf(pa / 101325.f, .190284f)) : NAN;
    pressureFlag = isfinite(alt) && (alt < p->altLow || alt > p->altHigh);
    if (mode == RAMP || mode == GAP) {
      if (s == 720) markCooling();
    }
    if (coolingAt >= 0 && returned < 0) {
      if (!validPair) coolingGap = true;
      if (!coolingGap && s > coolingAt && fmaxf(a.t, b.t) <= p->high) returned = s;
    }
    ttb = -1;
    rate = NAN;
    if (!validPair) {
      count = 0;
      highStart = clearStart = -1;
    } else {
      if (count == 61) {
        memmove(history, history + 1, 60 * sizeof(float));
        count--;
      }
      history[count++] = avg;
      if (!event) {
        if (!both)
          highStart = -1;
        else if (highStart < 0)
          highStart = s;
        if (highStart >= 0 && s - highStart >= 30) {
          event = true;
          if (confirmed < 0) confirmed = s;
          highStart = -1;
        }
      } else {
        if (fmaxf(a.t, b.t) > p->high - .5f)
          clearStart = -1;
        else if (clearStart < 0)
          clearStart = s;
        if (clearStart >= 0 && s - clearStart >= 30) {
          event = false;
          if (cleared < 0) cleared = s;
          clearStart = -1;
        }
      }
      if (count == 61) {
        const float u = history[30] - history[0], v = history[60] - history[30];
        rate = (u + v) * .5f;  // degrees per minute
        if (!event && !anyHigh && avg < p->high && u >= .1999f && u <= 1.0001f && v >= .1999f &&
            v <= 1.0001f) {
          const float eta = 60 * (p->high - avg) / rate;
          if (eta <= 180.01f) {
            ttb = (int)ceilf(eta - .001f);
            if (firstWatch < 0) firstWatch = s;
          }
        }
      }
    }
    state = stale      ? "STALE"
            : !pair    ? "MISSING"
            : split    ? "DISAGREE"
            : event    ? "ACTIVE"
            : both     ? "PENDING"
            : anyHigh  ? "CHECK"
            : ttb >= 0 ? "WATCH"
                       : "BELOW_OR_AT_TARGET";
    control(avg);
  }
  const char *status() const {
    if (stale) return high ? "REAR STALE + HIGH" : "REAR STALE";
    if (split) return high ? "DISAGREE + HIGH" : "REAR DISAGREE";
    if (missing) return high ? "MISSING + HIGH" : "PROBE MISSING";
    if (event)
      return (q[2].t > p->high || q[3].t > p->high) ? "REAR EVENT HIGH"
             : high                                 ? "HIGH + REAR RECOVERY"
                                                    : "REAR RECOVERING";
    if (high) return "HIGH READING";
    if (low) return "LOW READING";
    if (rhSplit) return "RH DISAGREE";
    if (rhWarn) return "RH ADVISORY";
    if (isfinite(margin) && margin <= 0) return "CONDENSE POSSIBLE";
    if (isfinite(margin) && margin < 2) return "LOW DEW MARGIN";
    if (!isfinite(margin)) return "MARGIN UNKNOWN";
    if (!isfinite(pa)) return "PRESSURE UNKNOWN";
    if (pressureFlag) return "PRESSURE CHECK";
    if (ttb >= 0) return "REAR TREND WATCH";
    return "IN DEMO BAND";
  }
  bool alert() const { return strcmp(status(), "IN DEMO BAND") != 0; }
  // One front and one rear zone, equally weighted. Mid is shown separately.
  // Never use this demonstration mean for threshold or event decisions.
  float frontRearMean() const {
    if (!q[0].valid || !validPair) return NAN;
    return .5f * q[0].t + .25f * (q[2].t + q[3].t);
  }
  int recovery() const { return returned < 0 ? -1 : returned - coolingAt; }
};

struct Packet {
  char text[2100];
  int used = 0;
  bool overflow = false;
  void add(const char *fmt, ...) {
    if (overflow) return;
    va_list ap;
    va_start(ap, fmt);
    int n = vsnprintf(text + used, sizeof(text) - used, fmt, ap);
    va_end(ap);
    if (n < 0 || n >= (int)sizeof(text) - used) {
      overflow = true;
      return;
    }
    used += n;
  }
  void num(float v) {
    if (isfinite(v))
      add("%.2f", v);
    else
      add("null");
  }
  void at(int value) {
    if (value >= 0)
      add("%d", value);
    else
      add("null");
  }
  void flag(bool v) { add(v ? "true" : "false"); }
  void values(const Probe &v) {
    add("\"temp\":");
    num(v.t);
    add(",\"hum\":");
    num(v.h);
    add(",\"dew\":");
    num(v.dew);
  }
  void encode(const Monitor &m, bool legacy, const char *boot, unsigned long seq,
              unsigned long uptime, int run, bool logOK, bool pwmOK) {
    used = 0;
    overflow = false;
    add("{\"type\":\"telemetry\",");
    values(m.q[0]);
    if (legacy) {
      add("}");
      return;
    }
    add(",\"v\":2,\"device\":\"aerosense-01\",\"boot\":\"%s\",\"seq\":%lu,\"uptimeMs\":%lu,\"run\":"
        "%d",
        boot, seq, uptime, run);
    add(",\"mode\":\"%s\",\"phase\":\"%s\",\"simS\":%d,\"status\":\"%s\"", MODES[m.mode], m.p->name,
        m.sec, m.status());
    add(",\"limits\":{\"minC\":%.1f,\"maxC\":%.1f,\"minRH\":%.1f,\"maxRH\":%.1f,\"minFt\":%.0f,"
        "\"maxFt\":%.0f,\"targetC\":%.1f}",
        m.p->low, m.p->high, m.p->rhLow, m.p->rhHigh, m.p->altLow, m.p->altHigh, m.p->target);
    add(",\"probes\":{");
    for (int i = 0; i < 4; i++) {
      add("%s\"%s\":{", i ? "," : "", NAMES[i]);
      values(m.q[i]);
      add("}");
    }
    add("},\"pressurePa\":");
    num(m.pa);
    add(",\"cabinAltitudeFt\":");
    num(m.alt);
    add(",\"surfaceC\":");
    num(m.surface);
    add(",\"marginC\":");
    num(m.margin);
    add(",\"flags\":{\"high\":");
    flag(m.high);
    add(",\"low\":");
    flag(m.low);
    add(",\"rh\":");
    flag(m.rhWarn);
    add(",\"pressure\":");
    flag(m.pressureFlag);
    add(",\"missing\":");
    flag(m.missing);
    add(",\"splitC\":");
    flag(m.split);
    add(",\"splitRH\":");
    flag(m.rhSplit);
    add(",\"stale\":");
    flag(m.stale);
    add("},\"rear\":{\"state\":\"%s\",\"eventOpen\":", m.state);
    flag(m.event);
    add(",\"rateCMin\":");
    num(m.rate);
    add(",\"etaS\":");
    at(m.ttb);
    add(",\"peakC\":");
    num(m.peak);
    add(",\"watchAtS\":");
    at(m.firstWatch);
    add(",\"highAtS\":");
    at(m.firstHigh);
    add(",\"confirmedAtS\":");
    at(m.confirmed);
    add(",\"clearedAtS\":");
    at(m.cleared);
    add(",\"aboveS\":%d,\"unknownS\":%d,\"coolAtS\":", m.aboveSec, m.unknownSec);
    at(m.coolingAt);
    add(",\"recoveryS\":");
    at(m.recovery());
    add(",\"recoveryGap\":");
    flag(m.coolingGap);
    add("},\"hotTrimDeg\":");
    num(m.angle);
    add(",\"pidClosedLoop\":");
    flag(m.mode == PID_TEST);
    add(",\"heatLoad\":");
    flag(m.load);
    add(",\"sdReady\":");
    flag(logOK);
    add(",\"pwmReady\":");
    flag(pwmOK);
    add("}");
  }
};

// GPIO, virtual actuators and offline storage.
DHTesp dht[4];
Adafruit_SSD1306 screen(128, 64, &Wire, -1);
Adafruit_BMP085 baro;
Monitor cabin;
bool oledOK = false, baroOK = false, logOK = false, pwmOK = false, muted = false;
std::atomic<bool> verbose{false};
unsigned long sampledAt = 0, seqID = 0, beepAt = 0;
bool beeping = false, finished = false;
int runID = 1;
char bootID[17] = {};
Packet fullFrame, wireFrame;
const char *logPath = "/cabin.csv";

bool pwmBegin() {
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  const bool a = ledcAttachChannel(TRIM, 50, 16, 0);
  const bool b = ledcAttachChannel(PIEZO, 1000, 8, 2);
  return a && b;
#else
  double a = ledcSetup(0, 50, 16), b = ledcSetup(2, 1000, 8);
  ledcAttachPin(TRIM, 0);
  ledcAttachPin(PIEZO, 2);
  return a > 0 && b > 0;
#endif
}
void writePWM(bool servo, unsigned duty) {
  if (!pwmOK) return;
#if ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(servo ? TRIM : PIEZO, duty);
#else
  ledcWrite(servo ? 0 : 2, duty);
#endif
}
void outputAngle(float a) {
  // Map 0..90 degrees to the first half of a 0.5..2.5 ms servo pulse range.
  writePWM(true, (unsigned)lroundf((500.f + a * 1000.f / 90.f) * 65535.f / 20000.f));
}
void quiet() {
  writePWM(false, 0);
  beeping = false;
}
void localOutputs() {
  outputAngle(cabin.angle);
  digitalWrite(LED, cabin.alert() ? HIGH : LOW);
  if (!muted &&
      (cabin.high || cabin.low || cabin.rhWarn || (isfinite(cabin.margin) && cabin.margin <= 0))) {
    writePWM(false, 128);
    beeping = true;
    beepAt = millis();
  } else
    quiet();
}
bool logRow() {
  if (!logOK) return false;
  File f = SD.open(logPath, FILE_APPEND);
  if (!f) return false;
  static Packet row;  // Keep the CSV buffer off the Arduino loop stack.
  row.used = 0;
  row.overflow = false;
  if (f.size() == 0)
    row.add(
        "boot,run,seq,sim_s,phase,mode,front_C,front_RH,mid_C,mid_RH,aftA_C,aftA_RH,aftB_C,aftB_RH,"
        "pressure_Pa,alt_ft,surface_C,margin_C,trim_deg,rear_state,eta_s,above_s,unknown_s,"
        "recovery_s,status,front_dew_C,mid_dew_C,aftA_dew_C,aftB_dew_C,front_rear_mean_C,"
        "rear_rate_C_min,watch_s,first_high_s,confirmed_s,cooling_s,cleared_s,recovery_gap,"
        "temp_disagree,rh_disagree,event_open,min_C,max_C,uptime_ms\n");
  row.add("%s,%d,%lu,%d,%s,%s", bootID, runID, seqID, cabin.sec, cabin.p->name, MODES[cabin.mode]);
  for (int i = 0; i < 4; i++) {
    row.add(",");
    row.num(cabin.q[i].t);
    row.add(",");
    row.num(cabin.q[i].h);
  }
  row.add(",");
  row.num(cabin.pa);
  row.add(",");
  row.num(cabin.alt);
  row.add(",");
  row.num(cabin.surface);
  row.add(",");
  row.num(cabin.margin);
  row.add(",");
  row.num(cabin.angle);
  row.add(",%s,", cabin.state);
  row.at(cabin.ttb);
  row.add(",%d,%d,", cabin.aboveSec, cabin.unknownSec);
  row.at(cabin.recovery());
  row.add(",%s", cabin.status());
  for (const Probe &probe : cabin.q) {
    row.add(",");
    row.num(probe.dew);
  }
  row.add(",");
  row.num(cabin.frontRearMean());
  row.add(",");
  row.num(cabin.rate);
  for (int stamp :
       {cabin.firstWatch, cabin.firstHigh, cabin.confirmed, cabin.coolingAt, cabin.cleared}) {
    row.add(",");
    row.at(stamp);
  }
  row.add(",%d,%d,%d,%d,%.1f,%.1f,%lu\n", cabin.coolingGap, cabin.split, cabin.rhSplit, cabin.event,
          cabin.p->low, cabin.p->high, sampledAt);
  bool ok = !row.overflow && f.print(row.text) == (size_t)row.used;
  f.close();
  return ok;
}

// Only the networking task accesses the client. Queue depth one keeps the latest reading.
// The device credential belongs only in the authentication message, never in logs or telemetry.
// Use the CA bundle linked into the ESP32 core. TLS checks the server hostname.
extern "C" {
extern const uint8_t _binary_x509_crt_bundle_start[];
extern const uint8_t _binary_x509_crt_bundle_end[];
}

// The sensor task can report progress even while the network task is inside TLS.
// Only static labels and counters cross tasks, never host headers or credentials.
std::atomic<const char *> netStage{"OFFLINE"};
std::atomic<unsigned long> sentFrames{0}, dbReplies{0}, bufferedReplies{0};
std::atomic<int> tlsError{0};
std::atomic<unsigned> upgradeStatus{0};

void reportNetwork() {
  Serial.printf("[NET] stage=%s tcpTlsError=%d http=%u sent=%lu dbAck=%lu buffered=%lu\n",
                netStage.load(), tlsError.load(), upgradeStatus.load(), sentFrames.load(),
                dbReplies.load(), bufferedReplies.load());
}

// WebSockets 2.7.2 only reports failed connect() calls in its internal debug log.
// Read the ESP32 error on the actual socket before the next loop deletes it.
// This observes the normal verified connection, without a second TLS session.
class CabinSocket : public WebSocketsClient {
 public:
  // 4001 is AeroSense's private close code for a transport retry. A normal
  // close would incorrectly tell viewers that this run has ended.
  void retryStream() {
    if (isConnected()) WebSockets::clientDisconnect(&_client, 4001);
    else disconnect();
  }
  void pollLink() {
    const bool attempt = _client.status == WSC_NOT_CONNECTED && !_client.tcp;
    if (attempt) {
      if (millis() - _lastConnectionFail < _reconnectInterval) return;
      netStage = "DNS";
      tlsError = 0;
      upgradeStatus = 0;
      IPAddress address;
      if (!WiFi.hostByName(HOST, address)) {
        _lastConnectionFail = millis();
        netStage = "DNS_FAILED";
        Serial.println("[DNS] Failed to resolve HOST. Check the current tunnel hostname.");
        return;
      }
      netStage = "TCP_TLS";
      Serial.println("[DNS] Resolved. Opening verified TLS on port 443.");
    }
    WebSocketsClient::loop();
    if (attempt && _client.status == WSC_NOT_CONNECTED && _client.ssl) {
      char reason[128] = {};
      const int code = _client.ssl->lastError(reason, sizeof(reason));
      tlsError = code;
      netStage = "TCP_TLS_FAILED";
      Serial.printf("[TLS] TCP/TLS connection failed. Code=%d %s\n", code,
                    code < -1 ? reason : "No detailed TLS error available.");
    } else if (attempt && _client.status == WSC_HEADER) {
      netStage = "UPGRADE";
      Serial.println("[TLS] Verified. Waiting for the WebSocket upgrade.");
    }
    if (_client.status == WSC_HEADER && _client.cCode && _client.cCode != upgradeStatus.load()) {
      upgradeStatus = _client.cCode;
      Serial.printf("[WS] HTTP %u\n", upgradeStatus.load());
    }
  }
};
CabinSocket socketClient;
QueueHandle_t txQ = nullptr;
bool linkStarted = false, legacy = false;
char credential[129] = {};
std::atomic<bool> online{false}, firstReading{false};
unsigned long authAt = 0;
bool waitingAuth = false, authDenied = false;
static const unsigned long AUTH_TIMEOUT_MS = 10000;
// A v2 write gets an application reply even when PostgreSQL is offline.
// Watch that return path instead of running a second short pong deadline.
// Only the network task accesses these fields.
static const unsigned long REPLY_TIMEOUT_MS = 15000;
bool waitingReply = false;
unsigned long waitingSince = 0;
void trackWrite() {
  if (legacy || waitingReply) return;
  waitingSince = millis();
  waitingReply = true;
}
bool replyTimedOut() {
  return waitingReply && millis() - waitingSince >= REPLY_TIMEOUT_MS;
}
void blockTelemetry() {
  online = false;
  firstReading = false;
  waitingAuth = false;
  waitingReply = false;
  if (txQ) xQueueReset(txQ);
}
void rejectCredentials() {
  blockTelemetry();
  authDenied = true;
  netStage = "AUTH_REJECTED";
  memset(credential, 0, sizeof(credential));
  Serial.println("[WS] Authentication rejected. Telemetry blocked. Restart with a new device token.");
  socketClient.disconnect();
}
void wsEvent(WStype_t kind, uint8_t *data, size_t len) {
  if (kind == WStype_CONNECTED) {
    blockTelemetry();
    if (authDenied || !credential[0]) {
      socketClient.disconnect();
      return;
    }
    upgradeStatus = 101;
    netStage = "AUTH";
    waitingAuth = true;
    authAt = millis();
    char auth[180];
    snprintf(auth, sizeof(auth), "{\"type\":\"auth\",\"token\":\"%s\"}", credential);
    const bool sent = socketClient.sendTXT(auth);
    memset(auth, 0, sizeof(auth));
    if (!sent) {
      netStage = "AUTH_WRITE_FAILED";
      waitingAuth = false;
      socketClient.disconnect();
      return;
    }
    Serial.println("[WS] Connected, waiting for AUTH_OK");
  } else if (kind == WStype_TEXT) {
    if (authDenied) return;
    if (waitingAuth && millis() - authAt >= AUTH_TIMEOUT_MS) {
      netStage = "AUTH_TIMEOUT";
      Serial.println("[WS] AUTH_OK timeout. No telemetry sent.");
      blockTelemetry();
      socketClient.disconnect();
      return;
    }
    if (waitingAuth && len == 7 && memcmp(data, "AUTH_OK", 7) == 0) {
      waitingAuth = false;
      netStage = "AUTHENTICATED";
      online = true;
      if (!legacy) firstReading = true;
      Serial.println("[WS] AUTH_OK");
    } else if (!legacy && online && len >= 5 && len <= 14 && memcmp(data, "ACK ", 4) == 0) {
      char id[11] = {};
      memcpy(id, data + 4, len - 4);
      if (strspn(id, "0123456789") == len - 4) {
        waitingReply = false;
        ++dbReplies;
        netStage = "DB_ACK";
        Serial.printf("[WS] DB ACK seq=%s\n", id);
      }
    } else if (!legacy && online && len == 12 && memcmp(data, "ARCHIVE_FULL", 12) == 0) {
      waitingReply = false;
      netStage = "ARCHIVE_FULL";
      Serial.println("[WS] Live only. Archive queue full. Check PostgreSQL.");
    } else if (!legacy && online && len >= 10 && len <= 19 && memcmp(data, "BUFFERED ", 9) == 0) {
      for (size_t i = 9; i < len; ++i)
        if (data[i] < '0' || data[i] > '9') return;
      waitingReply = false;
      ++bufferedReplies;
      netStage = "BUFFERED";
      Serial.println("[WS] Redis buffered sample. No PostgreSQL ACK yet.");
    } else if (waitingAuth || (len == 10 && memcmp(data, "AUTH_ERROR", 10) == 0) ||
               (len == 9 && memcmp(data, "AUTH_FAIL", 9) == 0)) {
      rejectCredentials();
    }
  } else if (kind == WStype_DISCONNECTED || kind == WStype_ERROR) {
    // The library follows a failed TLS attempt with a cleanup callback.
    // Keep the specific failure visible. Never echo arbitrary payloads.
    const bool wasOnline = online.load();
    const bool wasWaiting = waitingAuth;
    blockTelemetry();
    if (authDenied) return;
    if (wasOnline) {
      netStage = "STREAM_CLOSED";
      Serial.println("[WS] Stream interrupted. Reconnecting automatically in the same run.");
    } else if (wasWaiting) netStage = "AUTH_CLOSED";
    else if (data && len == 23 && memcmp(data, "Header response timeout", 23) == 0)
      netStage = "UPGRADE_TIMEOUT";
    else if (!strcmp(netStage.load(), "UPGRADE")) netStage = "UPGRADE_FAILED";
    reportNetwork();
  }
}
void sender(void *) {
  netStage = "WIFI";
  WiFi.mode(WIFI_STA);
  WiFi.setAutoReconnect(true);
  WiFi.begin("Wokwi-GUEST", "", 6);
  Serial.println("[WiFi] Joining Wokwi-GUEST");
  bool clockRequested = false, started = false;
  unsigned long attempted = millis(), reported = 0;
  static Packet out;
  for (;;) {
    unsigned long now = millis();
    if (WiFi.status() != WL_CONNECTED) {
      if (started && (online || waitingAuth)) socketClient.retryStream();
      blockTelemetry();
      netStage = "WIFI";
      if (now - attempted >= 15000) {
        attempted = now;
        WiFi.reconnect();
      }
      vTaskDelay(pdMS_TO_TICKS(250));
      continue;
    }
    if (!clockRequested) {
      Serial.println("[WiFi] Connected. Synchronizing clock.");
      configTime(0, 0, "pool.ntp.org", "time.google.com");
      clockRequested = true;
    }
    if (time(nullptr) < 1735689600L) {
      netStage = "CLOCK";
      if (now - reported > 10000) {
        Serial.println("[TLS] Waiting for time sync");
        reported = now;
      }
      vTaskDelay(pdMS_TO_TICKS(250));
      continue;
    }
    if (!started) {
      // Deliberately retain the original subprotocol for the legacy path only.
      socketClient.onEvent(wsEvent);
      const char *path = legacy ? PATH_WS : PATH_V2;
      const char *protocol = legacy ? "arduino" : "";
      const uint8_t *roots = _binary_x509_crt_bundle_start;
#if ESP_ARDUINO_VERSION >= ESP_ARDUINO_VERSION_VAL(3, 0, 4)
      const size_t bytes = uintptr_t(_binary_x509_crt_bundle_end) - uintptr_t(roots);
      socketClient.beginSslWithBundle(HOST, 443, path, roots, bytes, protocol);
#else
      socketClient.beginSslWithBundle(HOST, 443, path, roots, protocol);
#endif
      socketClient.setReconnectInterval(1200);
      // The v2 server pings idle boards. WebSockets answers automatically.
      // Legacy connections do not have per-frame replies.
      if (legacy) socketClient.enableHeartbeat(15000, 3000, 2);
      started = true;
      netStage = "READY";
      Serial.printf("[WS] Target %s:443%s\n", HOST, path);
    }
    socketClient.pollLink();
    if (authDenied) {
      memset(credential, 0, sizeof(credential));
      for (;;)
        vTaskDelay(pdMS_TO_TICKS(5000));
    }
    if (waitingAuth && millis() - authAt >= AUTH_TIMEOUT_MS) {
      netStage = "AUTH_TIMEOUT";
      Serial.println("[WS] AUTH_OK timeout. No telemetry sent.");
      blockTelemetry();
      socketClient.disconnect();
    }
    if (online && replyTimedOut()) {
      netStage = "REPLY_TIMEOUT";
      Serial.println("[WS] No telemetry reply for 15s. Reconnecting.");
      blockTelemetry();
      socketClient.retryStream();
    }
    if (online && !waitingAuth && !authDenied && socketClient.isConnected() &&
        xQueueReceive(txQ, &out, 0) == pdTRUE) {
      if (!socketClient.sendTXT(out.text, out.used)) {
        blockTelemetry();
        netStage = "WRITE_FAILED";
        Serial.println("[WS] Write failed");
        socketClient.retryStream();
      } else {
        trackWrite();
        ++sentFrames;
        if (sentFrames.load() == 1 || verbose)
          Serial.println("[WS] Frame written to socket");
      }
    }
    vTaskDelay(pdMS_TO_TICKS(10));
  }
}
void startLink(const char *key, bool old) {
  if (linkStarted || !txQ) {
    Serial.println("Restart before changing links.");
    return;
  }
  if (!HOST[0] ||
      strspn(HOST, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.-") != strlen(HOST)) {
    Serial.println("[DNS] Use a bare hostname in HOST, without scheme, port or path.");
    netStage = "INVALID_HOST";
    return;
  }
  size_t n = strlen(key);
  if (n < 32 || n > 128 ||
      strspn(key, "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-") != n) {
    Serial.println("Use 32-128 letters, digits, underscore or hyphen.");
    return;
  }
  memcpy(credential, key, n + 1);
  legacy = old;
  linkStarted = xTaskCreate(sender, "cabin-wss", 12288, nullptr, 1, nullptr) == pdPASS;
  if (!linkStarted) {
    memset(credential, 0, sizeof(credential));
    Serial.println("No space for network task");
  } else
    Serial.println(legacy ? "[WS] Legacy front-only mode" : "[WS] Expanded v2 mode");
}
void screenUpdate() {
  if (!oledOK) return;
  const Monitor &m = cabin;
  screen.clearDisplay();
  screen.setCursor(0, 0);
  screen.printf("%s %s\n", m.p->name, MODES[m.mode]);
  for (int i = 0; i < 4; i++) {
    if (m.q[i].valid)
      screen.printf("%s %5.1fC %5.1f%%\n", LABELS[i], m.q[i].t, m.q[i].h);
    else
      screen.printf("%s MISSING\n", LABELS[i]);
  }
  if (m.ttb >= 0)
    screen.printf("ETA %ds  V %.0fdeg\n", m.ttb, m.angle);
  else if (m.replay() && isfinite(m.frontRearMean()) && m.sec % 60 == 0)
    screen.printf("F/R mean %.1fC\n", m.frontRearMean());
  else if (!m.replay() && seqID % 3 == 0 && isfinite(m.q[0].dew))
    screen.printf("Front dew %.1fC\n", m.q[0].dew);
  else if (seqID % 2 == 0) {
    if (isfinite(m.alt))
      screen.printf("Alt %.0fft V %.0fdeg\n", m.alt, m.angle);
    else
      screen.printf("Alt -- V %.0fdeg\n", m.angle);
  } else if (isfinite(m.margin))
    screen.printf("Wall %.1f M %.1f\n", m.surface, m.margin);
  else
    screen.printf("Wall %.1f M --\n", m.surface);
  screen.printf("%s %s %02d:%02d\n",
                online        ? "WSS"
                : linkStarted ? "WAIT"
                              : "OFF",
                logOK ? "SD" : "--", m.sec / 60, m.sec % 60);
  screen.print(m.status());
  screen.display();
}
void beginRun(int mode, int phase) {
  if (mode != MANUAL) phase = 0;  // Replays always use the same baseline limits.
  cabin.reset(mode, phase);
  finished = false;
  runID++;
  quiet();
  outputAngle(0);
  digitalWrite(LED, LOW);
  if (txQ) xQueueReset(txQ);
  Serial.printf("[RUN] %d %s %s. New sample in <=2s.\n", runID, MODES[mode], PHASES[phase].name);
}
void action() {
  if (cabin.mode == PID_TEST) {
    cabin.load = !cabin.load;
    if (!cabin.load) cabin.markCooling();
    Serial.println(cabin.load ? "PID heat load ON" : "PID heat load OFF");
  } else if (cabin.mode == MANUAL && cabin.event && cabin.validPair && cabin.coolingAt < 0 &&
             fmaxf(cabin.q[2].t, cabin.q[3].t) > cabin.p->high) {
    cabin.markCooling();
    Serial.println("Cooling marker recorded. Lower both rear sliders to test response.");
  } else
    Serial.println(cabin.replay() ? "Scripted test. Use green to change modes."
                                  : "Mark cooling once during a confirmed rear high event.");
}
void phaseNext() {
  if (cabin.mode != MANUAL) {
    Serial.println("Use sensors mode for phase selection.");
    return;
  }
  beginRun(MANUAL, (cabin.phase + 1) % 5);
}
void help() {
  Serial.println("AeroSense v2 | sensors ramp drift common gap spike pid");
  Serial.println("Commands: phase | next | action | reset | mute | json | net | help");
  Serial.println("Connect once per boot: legacy <demo-token> OR v2 <demo-token>");
  Serial.println("Use disposable simulator-only keys. Do not paste production secrets.");
}
void command(char *s) {
  if (!strcmp(s, "net")) {
    reportNetwork();
    return;
  }
  if (!strncmp(s, "legacy ", 7)) {
    startLink(s + 7, true);
    return;
  }
  if (!strncmp(s, "v2 ", 3)) {
    startLink(s + 3, false);
    return;
  }
  for (int i = 0; i < 7; i++)
    if (!strcmp(s, MODES[i])) {
      beginRun(i, 0);
      return;
    }
  if (!strcmp(s, "phase"))
    phaseNext();
  else if (!strcmp(s, "next"))
    beginRun((cabin.mode + 1) % 7, 0);
  else if (!strcmp(s, "reset"))
    beginRun(cabin.mode, cabin.phase);
  else if (!strcmp(s, "mute")) {
    muted = !muted;
    quiet();
    Serial.println(muted ? "Sound off" : "Sound on");
  } else if (!strcmp(s, "action"))
    action();
  else if (!strcmp(s, "json")) {
    verbose = !verbose;
    Serial.println(verbose ? "Expanded JSON on" : "Expanded JSON off");
  } else
    help();
}
void consoleInput() {
  static char line[144] = {};
  static unsigned pos = 0;
  static bool excess = false;
  while (Serial.available()) {
    int x = Serial.read();
    if (x < 0) break;
    if (x == '\n' || x == '\r') {
      if (excess)
        Serial.println("Command too long");
      else if (pos) {
        line[pos] = 0;
        command(line);
      }
      memset(line, 0, sizeof(line));
      pos = 0;
      excess = false;
    } else if (pos < sizeof(line) - 1 && x >= 32 && x <= 126)
      line[pos++] = (char)x;
    else
      excess = true;
  }
}
struct Key {
  int pin;
  bool raw = false, stable = false;
  unsigned long at = 0;
  explicit Key(int n) : pin(n) {}
  bool pressed() {
    bool down = digitalRead(pin) == LOW;
    if (down != raw) {
      at = millis();
      raw = down;
    }
    if (stable != raw && millis() - at >= 35) {
      stable = raw;
      return stable;
    }
    return false;
  }
};
Key phaseButton(BTN_PHASE), modeButton(BTN_MODE), actionButton(BTN_ACTION);
void capture(unsigned long now, unsigned long elapsed) {
  // Keep the terminal frame for a full slot, then sample the real sliders
  // in a fresh run. Never freeze the stream or repeat the last test point.
  if (finished) beginRun(MANUAL, 0);
  cabin.surface = 40.f * analogRead(SURFACE) / 4095.f;
  cabin.pa = baroOK ? (float)baro.readPressure() : NAN;
  if (cabin.mode == MANUAL) {
    for (int i = 0; i < 4; i++) {
      TempAndHumidity v = dht[i].getTempAndHumidity();
      if (dht[i].getStatus() == DHTesp::ERROR_NONE)
        cabin.q[i].set(v.temperature, v.humidity);
      else
        cabin.q[i].set(NAN, NAN);
    }
  }
  // 15x replays: evaluate every 2 simulated seconds, publish the 30-second snapshots.
  // Manual and PID runs advance at 1x. A missed full slot interrupts confirmation.
  if (cabin.replay()) {
    const int stop = cabin.sec < 0 ? 0 : cabin.sec + 30;
    do {
      cabin.step(cabin.sec + 2);
    } while (cabin.sec < stop);
    if (cabin.sec >= 1200) finished = true;
  } else {
    const int slots = (int)(elapsed / PERIOD_MS);
    cabin.step(cabin.sec < 0 ? 0 : cabin.sec + 2 * (slots < 1 ? 1 : slots));
  }
  seqID++;
  localOutputs();
  logOK = logRow();
  screenUpdate();
  fullFrame.encode(cabin, false, bootID, seqID, now, runID, logOK, pwmOK);
  if (fullFrame.overflow) {
    Serial.println("Telemetry overflow");
    return;
  }
  if (verbose)
    Serial.println(fullFrame.text);
  else
    Serial.printf(
        "[%s %ds] F %.1f M %.1f A %.1f B %.1f | %s | %s | ETA=%d | above=%ds | return=%ds | "
        "margin=%.1f | trim=%.0f\n",
        MODES[cabin.mode], cabin.sec, cabin.q[0].t, cabin.q[1].t, cabin.q[2].t, cabin.q[3].t,
        cabin.status(), cabin.state, cabin.ttb, cabin.aboveSec, cabin.recovery(), cabin.margin,
        cabin.angle);
  if (linkStarted && online) {
    if (legacy) {
      if (cabin.mode == MANUAL && cabin.q[0].valid && isfinite(cabin.q[0].dew)) {
        wireFrame.encode(cabin, true, bootID, seqID, now, runID, logOK, pwmOK);
        if (!wireFrame.overflow) xQueueOverwrite(txQ, &wireFrame);
      }
    } else
      xQueueOverwrite(txQ, &fullFrame);
  }
  if (finished)
    Serial.println("END at 20:00. Returning to sensors on the next capture.");
}
void setup() {
  Serial.begin(115200);
  snprintf(bootID, sizeof(bootID), "%08lx%08lx", (unsigned long)esp_random(),
           (unsigned long)esp_random());
  pinMode(BTN_PHASE, INPUT_PULLUP);
  pinMode(BTN_MODE, INPUT_PULLUP);
  pinMode(BTN_ACTION, INPUT_PULLUP);
  pinMode(LED, OUTPUT);
  digitalWrite(LED, LOW);
  pinMode(SURFACE, INPUT);
  analogReadResolution(12);
  pwmOK = pwmBegin();
  quiet();
  outputAngle(0);
  Wire.begin(21, 22);
  oledOK = screen.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  if (oledOK) {
    screen.clearDisplay();
    screen.setTextSize(1);
    screen.setTextColor(SSD1306_WHITE);
    screen.setTextWrap(false);
    screen.setCursor(0, 0);
    screen.println("AEROSENSE V2");
    screen.println("Sampling in 2s...");
    screen.display();
  }
  baroOK = baro.begin();
  for (int i = 0; i < 4; i++)
    dht[i].setup(DHT_PINS[i], DHTesp::DHT22);
  SPI.begin(18, 19, 23, SD_CS);
  logOK = SD.begin(SD_CS);
  txQ = xQueueCreate(1, sizeof(Packet));
  cabin.reset(MANUAL, 0);
  Serial.printf("OLED=%d BMP=%d PWM=%d SD=%d Queue=%d\n", oledOK, baroOK, pwmOK, logOK,
                txQ != nullptr);
  if (websocketToken[0]) {
    startLink(websocketToken, false);
  } else {
    help();
    Serial.println("[WS] Offline. Waiting for a device token. No telemetry sent.");
  }
  sampledAt = millis();
}
void loop() {
  consoleInput();
  // Keep status visible even if the separate networking task is blocked in connect().
  static unsigned long lastReport = 0;
  if (linkStarted && millis() - lastReport >= 15000) {
    lastReport = millis();
    reportNetwork();
  }
  if (phaseButton.pressed()) phaseNext();
  if (modeButton.pressed()) beginRun((cabin.mode + 1) % 7, 0);
  if (actionButton.pressed()) action();
  const unsigned long now = millis();
  if (beeping && now - beepAt >= 300) quiet();
  unsigned long elapsed = now - sampledAt;
  // Only the sensor task reads fullFrame. After AUTH_OK, publish this boot's
  // current sample right away unless the next capture is almost due.
  if (firstReading.exchange(false) && online && !legacy &&
      cabin.sec >= 0 && fullFrame.used && !fullFrame.overflow &&
      elapsed < PERIOD_MS - 600) {
    xQueueOverwrite(txQ, &fullFrame);
  }
  if (elapsed >= PERIOD_MS) {
    sampledAt = now;
    capture(now, elapsed);
  }
  delay(2);
}
