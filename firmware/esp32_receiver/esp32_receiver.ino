// ESP32 / Arduino receiver for PartyBox Console (default format: JSON lines @ 230400).
// Drives a 3-channel RGB strip via PWM. Adapt pins; for WS2812 use FastLED with the same r,g,b.
// Baud 230400. Parses lines like: {"r":12,"g":200,"b":40,"bass":180,"mid":90,"high":40,"drop":0,"kick":1}
const int PR = 25, PG = 26, PB = 27;   // ESP32 pins (LEDC)
String line;

void setup() {
  Serial.begin(230400);
  ledcAttach(PR, 5000, 8); ledcAttach(PG, 5000, 8); ledcAttach(PB, 5000, 8); // core 3.x API
  Serial.println("PartyBox receiver ready");
}
int field(const String& s, const char* k) {
  int i = s.indexOf(String("\"") + k + "\":"); if (i < 0) return 0;
  return s.substring(i + strlen(k) + 3).toInt();
}
void loop() {
  while (Serial.available()) {
    char c = Serial.read();
    if (c == '\n') {
      ledcWrite(PR, field(line, "r")); ledcWrite(PG, field(line, "g")); ledcWrite(PB, field(line, "b"));
      line = "";
    } else if (line.length() < 200) line += c;
  }
}
