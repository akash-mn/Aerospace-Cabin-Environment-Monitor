#pragma once
// Stubbed host interfaces for control-flow tests only. No radio, pin or TLS emulation.
#include <cstdio>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <string>
#include <cassert>
#include <cstdlib>
#define PROGMEM
#ifndef ESP_ARDUINO_VERSION_MAJOR
#define ESP_ARDUINO_VERSION_MAJOR 3
#endif
constexpr int HIGH=1, LOW=0, OUTPUT=1, INPUT_PULLUP=2, INPUT=0, SSD1306_SWITCHCAPVCC=2, SSD1306_WHITE=1, FILE_APPEND=1, WIFI_STA=1, WL_CONNECTED=3,pdPASS=1,pdTRUE=1;
unsigned long nowMS=0;unsigned ledDuty[40]={};
unsigned long millis(){return nowMS;} void delay(int n){nowMS+=n;}
void pinMode(int,int){}void digitalWrite(int p,int v){ledDuty[p]=v;}
int pressedPin=-1;
int digitalRead(int pin){return pin==pressedPin ? LOW : HIGH;}int analogRead(int){return 2048;}void analogReadResolution(int){}
uint32_t esp_random(){return 49327;}
void configTime(int,int,const char*,const char*){}
#if ESP_ARDUINO_VERSION_MAJOR >= 3
bool ledcAttachChannel(int,int,int,int){return true;}
bool ledcWrite(int p,unsigned duty){ledDuty[p]=duty;return true;}
#else
int ledcSetup(int,int,int){return 1;}void ledcAttachPin(int,int){}void ledcWrite(int p,int d){ledDuty[p]=d;}
#endif
struct Display{void begin(int,int=0,int=0,int=0){}void print(const char*){}void println(const char* =""){}template<typename...T>void printf(const char*,T...){} int available(){return 0;}int read(){return -1;}}Serial,SPI,Wire;
struct Adafruit_SSD1306:Display{
  Adafruit_SSD1306(int,int,Display*,int){}bool begin(int,int){return true;}
  void setTextSize(int){}void setCursor(int,int){}void setTextColor(int){}void setTextWrap(bool){}void clearDisplay(){} void display(){}
};
struct Adafruit_BMP085{bool begin(){return true;}int32_t readPressure(){return 101325;}};
struct TempAndHumidity {float temperature;float humidity;};
struct DHTesp{enum {DHT22, ERROR_NONE}; int status=ERROR_NONE; int getStatus(){return status;}int pin=0;void setup(int p,int){pin=p;}TempAndHumidity value={22.f,45.f};TempAndHumidity getTempAndHumidity(){return value;}};
std::string logfile;
struct File{operator bool(){return true;}size_t size(){return logfile.size();}size_t print(const char*s){logfile+=s;return strlen(s);}void close(){}};
struct {bool begin(int){return true;} File open(const char*,int){return {};}} SD;
struct IPAddress {};
struct {
  bool dnsOK=true;
  int hostByName(const char*,IPAddress&){return dnsOK;}
  void mode(int){} void setAutoReconnect(bool){}void begin(const char*,const char*,int){}int status(){return 3;}void reconnect(){}} WiFi;
enum WStype_t {WStype_CONNECTED,WStype_TEXT,WStype_DISCONNECTED,WStype_ERROR};
enum {WSC_NOT_CONNECTED, WSC_HEADER};
struct WebSockets {
  uint16_t closeCode = 0;
  void clientDisconnect(void*, uint16_t code) { closeCode = code; }
};
struct WebSocketsClient : protected WebSockets{
  using WebSockets::closeCode;
  struct Transport {
    int lastError(char*buf,size_t n){snprintf(buf,n,"certificate check failed");return -9984;}
  } tls;
  struct {
    int status=WSC_NOT_CONNECTED;
    void *tcp=nullptr;
    Transport *ssl=nullptr;
    uint16_t cCode=0;
  } _client;
  unsigned long _reconnectInterval=5000,_lastConnectionFail=0;
  bool failTLS=false;
  std::string last;
  void beginSslWithBundle(const char*,uint16_t,const char*,const uint8_t*,const char*){}
  void beginSslWithBundle(const char*,uint16_t,const char*,const uint8_t*,size_t,const char*){}
  void setReconnectInterval(int){} void onEvent(void(*)(WStype_t,uint8_t*,size_t)){}
  void enableHeartbeat(int,int,int){}bool isConnected(){return true;}
  void loop(){
    if(_client.tcp) return;
    _client.tcp=_client.ssl=&tls;
    if(!failTLS) _client.status=WSC_HEADER;
  }
  void disconnect(){}bool sendTXT(char*m,size_t n=0){last=std::string(m,n?n:strlen(m));return true;}
};
using QueueHandle_t=void*;
uint8_t qmem[4096]={};size_t qsize=0;bool queued=false;
void *xQueueCreate(int,size_t n){assert(n<=sizeof(qmem));qsize=n;return qmem;}
void xQueueOverwrite(void*,void*p){memcpy(qmem,p,qsize);queued=true;}
void xQueueReset(void*){queued=false;}int xQueueReceive(void*,void*,int){return 0;}
int xTaskCreate(void(*)(void*),const char*,int,void*,int,void*){return pdPASS;}
int pdMS_TO_TICKS(int n){return n;} void vTaskDelay(int){}

#define ESP_ARDUINO_VERSION_VAL(a,b,c) (((a)<<16)|((b)<<8)|(c))
#define ESP_ARDUINO_VERSION ESP_ARDUINO_VERSION_VAL(ESP_ARDUINO_VERSION_MAJOR,3,7)
extern "C" {
extern const uint8_t _binary_x509_crt_bundle_start[] = {0,1};
extern const uint8_t _binary_x509_crt_bundle_end[] = {0};
}
