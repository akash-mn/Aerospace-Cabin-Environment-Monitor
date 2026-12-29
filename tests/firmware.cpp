#include "../firmware/sketch.ino"
#include <fstream>
#include <iostream>
static int checks=0;
#define EXPECT(x) do{++checks;if(!(x)){std::cerr<<"Failure at "<<__LINE__<<": "<<#x<<"\n";return 1;}}while(0)
static void advance(){nowMS+=2000;loop();}
static void press(int pin){
  pressedPin=pin;loop();nowMS+=40;loop();nowMS+=40;loop();
  pressedPin=-1;loop();nowMS+=40;loop();
}
int main(int argc, char**){
  if(argc>1){
    // Private token startup. Only the authentication message may leave before approval.
    std::string key(64,'K');
    websocketToken=key.c_str();
    setup();advance();
    EXPECT(linkStarted&&!legacy&&!online&&!queued);
    wsEvent(WStype_CONNECTED,nullptr,0);advance();
    EXPECT(waitingAuth&&!online&&!queued);
    EXPECT(socketClient.last=="{\"type\":\"auth\",\"token\":\""+key+"\"}");
    wsEvent(WStype_TEXT,(uint8_t*)"AUTH_OK_EXTRA",13);advance();
    EXPECT(!waitingAuth&&!online&&authDenied&&!queued);
    EXPECT(!strcmp(netStage.load(),"AUTH_REJECTED"));
    std::cout<<"Private v2 startup and invalid acknowledgment checks passed\n";
    return 0;
  }
  setup();advance();
  EXPECT(cabin.sec==0&&cabin.mode==0&&cabin.q[0].t==22);
  EXPECT(logfile.find("boot,run,seq") == 0);
  EXPECT(!online&&!linkStarted&&!queued);
  EXPECT(fabs(cabin.alt)<1);
  EXPECT(fabs(cabin.q[0].dew-9.52)<.08);
  EXPECT(cabin.angle==30);
  // Check connection stage reporting without granting permission to publish.
  EXPECT(!strcmp(netStage.load(),"OFFLINE"));
  CabinSocket transport;
  WiFi.dnsOK=false;
  nowMS+=5000;transport.pollLink();
  EXPECT(!strcmp(netStage.load(),"DNS_FAILED")&&!transport._client.tcp);
  WiFi.dnsOK=true;
  transport.pollLink();EXPECT(!transport._client.tcp);
  transport.failTLS=true;
  nowMS+=5000;transport.pollLink();
  EXPECT(!strcmp(netStage.load(),"TCP_TLS_FAILED")&&tlsError==-9984);
  CabinSocket tunnel;
  tunnel.pollLink();
  EXPECT(!strcmp(netStage.load(),"UPGRADE")&&tlsError==0);
  tunnel._client.cCode=403;tunnel.pollLink();
  EXPECT(upgradeStatus==403&&!online&&!queued);
  wsEvent(WStype_DISCONNECTED,nullptr,0);
  EXPECT(!strcmp(netStage.load(),"UPGRADE_FAILED"));
  startLink("bad",true); EXPECT(!linkStarted);
  std::string dummy(40,'Z');startLink(dummy.c_str(),true);EXPECT(linkStarted);
  advance();EXPECT(!queued);
  wsEvent(WStype_CONNECTED,nullptr,0);EXPECT(!online&&socketClient.last.find("auth")!=std::string::npos);
  wsEvent(WStype_TEXT,(uint8_t*)"AUTH_OK",7);advance();EXPECT(online&&queued);
  trackWrite();EXPECT(!waitingReply); // Legacy frames have no receipt.
  EXPECT(strstr((const char*)qmem,"\"type\":\"telemetry\"")&&strstr((const char*)qmem,"\"v\":")==nullptr);
  std::ofstream("examples/legacy.json")<<(char*)qmem<<"\n";
  beginRun(RAMP,0);advance();EXPECT(!queued);
  legacy=false;std::ofstream frames("examples/replay.ndjson");
  for(int k=1;k<=6;k++){
    beginRun(k,0);
    for(int i=0;i<=40;i++){
      if(i==25&&k==PID_TEST)action();
      advance();EXPECT(queued&&!fullFrame.overflow&&fullFrame.used<2048);
      EXPECT(strstr(fullFrame.text,dummy.c_str())==nullptr);
      frames<<fullFrame.text<<"\n";
      if(i==4&&k==RAMP)EXPECT(cabin.ttb==180&&cabin.sec==120&&cabin.firstWatch==120);
      if(i==20){
        if(k==RAMP){EXPECT(cabin.event&&!cabin.split&&cabin.q[2].t==26&&cabin.q[3].t==26&&cabin.q[0].t==22);std::ofstream("examples/expanded.json")<<fullFrame.text<<"\n";}
        if(k==DRIFT)EXPECT(!cabin.event&&cabin.split&&cabin.high&&cabin.angle==0);
        if(k==COMMON)EXPECT(cabin.event&&!cabin.split);
        if(k==GAP)EXPECT(cabin.stale&&cabin.event&&!cabin.validPair&&isnan(cabin.margin));
        if(k==SPIKE_TEST)EXPECT(!cabin.event&&cabin.high);
        if(k==PID_TEST)EXPECT(cabin.load&&cabin.plant>24&&cabin.angle<1);
      }
    }
    if(k==RAMP){EXPECT(cabin.sec==1200&&finished);EXPECT(cabin.aboveSec==648&&cabin.recovery()==236);
      EXPECT(cabin.firstHigh==308&&cabin.confirmed==338&&cabin.cleared==1046);}
    if(k==GAP)EXPECT(cabin.unknownSec==90&&cabin.aboveSec==558);
    if(k==SPIKE_TEST)EXPECT(cabin.aboveSec==2&&cabin.confirmed<0);
    if(k!=PID_TEST){
      int ended=runID;
      advance();
      EXPECT(online&&queued&&!finished&&runID==ended+1&&cabin.mode==MANUAL&&cabin.sec==0);
      EXPECT(strstr((char*)qmem,"\"mode\":\"sensors\"")!=nullptr);
    }
    if(k==PID_TEST){EXPECT(!cabin.load);for(int n=0;n<140;n++)advance(); EXPECT(fabs(cabin.plant-22)<.25);}
  }
  wsEvent(WStype_DISCONNECTED,nullptr,0);EXPECT(!online);
  beginRun(MANUAL,0);advance();EXPECT(!queued);
  for(int i=1;i<=5;i++){phaseNext();advance();EXPECT(cabin.phase==i%5);}
  cabin.surface=8;cabin.step(2);EXPECT(cabin.margin<0);
  cabin.q[2].set(22,0);cabin.step(4);EXPECT(isnan(cabin.margin));
  cabin.q[2].set(22,45);cabin.q[3].set(24.5,45);cabin.step(6);EXPECT(!cabin.split);
  cabin.q[2].set(NAN,35);cabin.step(8);EXPECT(!cabin.validPair);
  cabin.step(12);EXPECT(cabin.stale);
  cabin.pa=75300;cabin.step(14);EXPECT(cabin.alt>7800&&cabin.alt<8200);
  // Disconnected, late and rejected handshakes must never unlock the queue.
  beginRun(MANUAL,0);advance();
  wsEvent(WStype_TEXT,(uint8_t*)"AUTH_OK",7);advance();
  EXPECT(!online&&!waitingAuth&&!queued);
  wsEvent(WStype_CONNECTED,nullptr,0);advance();
  EXPECT(waitingAuth&&!online&&!queued);
  nowMS+=AUTH_TIMEOUT_MS;
  wsEvent(WStype_TEXT,(uint8_t*)"AUTH_OK",7);advance();
  EXPECT(!online&&!waitingAuth&&!queued);
  EXPECT(!strcmp(netStage.load(),"AUTH_TIMEOUT"));
  wsEvent(WStype_CONNECTED,nullptr,0);
  EXPECT(!strcmp(netStage.load(),"AUTH")&&upgradeStatus==101);
  wsEvent(WStype_TEXT,(uint8_t*)"AUTH_OK",7);
  const auto authSeq=seqID;
  loop();
  EXPECT(online&&queued&&seqID==authSeq&&!strcmp(netStage.load(),"AUTHENTICATED"));
  EXPECT(!strcmp((const char*)qmem,fullFrame.text));
  EXPECT(!strcmp(HOST,"aerospace-cabin-environment-monitor-zeta.vercel.app"));
  trackWrite();nowMS+=REPLY_TIMEOUT_MS-1;
  EXPECT(waitingReply&&!replyTimedOut());
  trackWrite();nowMS++;EXPECT(replyTimedOut()); // Writes cannot postpone a dead stream.
  socketClient.retryStream();EXPECT(socketClient.closeCode==4001);
  wsEvent(WStype_TEXT,(uint8_t*)"BUFFERED x",10);
  EXPECT(bufferedReplies==0&&waitingReply);
  wsEvent(WStype_TEXT,(uint8_t*)"BUFFERED 3",10);
  EXPECT(bufferedReplies==1&&!strcmp(netStage.load(),"BUFFERED")&&!waitingReply);
  trackWrite();
  wsEvent(WStype_TEXT,(uint8_t*)"ACK 4",5);
  EXPECT(dbReplies==1&&!strcmp(netStage.load(),"DB_ACK")&&!waitingReply);
  trackWrite();wsEvent(WStype_TEXT,(uint8_t*)"ARCHIVE_FULL",12);
  EXPECT(!waitingReply&&online);
  char ncmd[]="net";command(ncmd);
  EXPECT(online&&queued&&dbReplies==1);
  // Exercise actual debounced GPIO events on the same authenticated v2 connection.
  std::ofstream buttons("examples/buttons.ndjson");
  beginRun(MANUAL,0);advance();
  buttons<<(char*)qmem<<"\n";
  for(int i=1;i<=5;i++){
    const int previous=runID;
    press(BTN_PHASE);
    EXPECT(online&&!queued&&runID==previous+1);
    advance();
    EXPECT(online&&queued&&cabin.phase==i%5);
    buttons<<(char*)qmem<<"\n";
  }
  press(BTN_ACTION);EXPECT(cabin.coolingAt<0);
  dht[2].value.temperature=dht[3].value.temperature=26;
  for(int i=0;i<16;i++)advance();
  EXPECT(cabin.event&&cabin.coolingAt<0);
  press(BTN_ACTION);EXPECT(online&&cabin.coolingAt==cabin.sec);
  advance();buttons<<(char*)qmem<<"\n";
  dht[2].value.temperature=dht[3].value.temperature=22;
  for(int k=1;k<=6;k++){
    const int previous=runID;
    press(BTN_MODE);
    EXPECT(online&&!queued&&runID==previous+1&&cabin.mode==k);
    advance();EXPECT(online&&queued);
    buttons<<(char*)qmem<<"\n";
    press(BTN_PHASE);press(BTN_ACTION);
    EXPECT(online&&runID==previous+1&&cabin.phase==0&&!cabin.load);
    for(int n=0;n<20;n++)advance();
    EXPECT(online&&queued);
    buttons<<(char*)qmem<<"\n";
    if(k==PID_TEST){
      press(BTN_ACTION);advance();EXPECT(online&&queued&&cabin.load);
      buttons<<(char*)qmem<<"\n";
    }
  }
  // A retry in a scenario can immediately send its current sample, but a
  // mode change before a new capture must never repeat the previous run.
  wsEvent(WStype_DISCONNECTED,nullptr,0);
  wsEvent(WStype_CONNECTED,nullptr,0);
  wsEvent(WStype_TEXT,(uint8_t*)"AUTH_OK",7);loop();
  EXPECT(online&&queued&&!strcmp((char*)qmem,fullFrame.text));
  press(BTN_MODE);EXPECT(online&&!queued&&cabin.mode==MANUAL);
  wsEvent(WStype_DISCONNECTED,nullptr,0);
  wsEvent(WStype_CONNECTED,nullptr,0);
  wsEvent(WStype_TEXT,(uint8_t*)"AUTH_OK",7);loop();
  EXPECT(online&&!queued);
  advance();EXPECT(online&&queued);
  buttons<<(char*)qmem<<"\n";
  trackWrite();
  wsEvent(WStype_DISCONNECTED,nullptr,0);
  EXPECT(!online&&!queued&&!waitingReply&&!strcmp(netStage.load(),"STREAM_CLOSED"));
  wsEvent(WStype_CONNECTED,nullptr,0);
  wsEvent(WStype_TEXT,(uint8_t*)"AUTH_ERROR",10);advance();
  EXPECT(authDenied&&!online&&!queued&&!credential[0]);
  wsEvent(WStype_CONNECTED,nullptr,0);
  wsEvent(WStype_TEXT,(uint8_t*)"AUTH_OK",7);advance();
  EXPECT(!online&&!waitingAuth&&!queued);
  std::cout<<checks<<" firmware checks passed with mock peripherals, branch "<<ESP_ARDUINO_VERSION_MAJOR<<"\n";
}
