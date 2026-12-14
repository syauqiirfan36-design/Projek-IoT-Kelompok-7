#pragma once

// Copy this file to secrets.h, then replace every REPLACE_ value locally.
// Do not put real values in this example file, screenshots, or shared code.

// Wi-Fi SSID for a 2.4 GHz network. ESP32-C3 does not support 5 GHz Wi-Fi.
#define BOM_WIFI_SSID "REPLACE_WITH_2_4_GHZ_WIFI_SSID"

// Password for the Wi-Fi network above; case-sensitive.
#define BOM_WIFI_PASS "REPLACE_WITH_WIFI_PASSWORD"

// API key created in the Groq console.
#define BOM_GROQ_API_KEY "REPLACE_WITH_GROQ_API_KEY"

// Choose a model ID currently enabled for your Groq account.
#define BOM_GROQ_MODEL "REPLACE_WITH_SUPPORTED_GROQ_MODEL"

// Bot token issued by BotFather. Keep it private.
#define BOM_TELEGRAM_BOT_TOKEN "REPLACE_WITH_TELEGRAM_BOT_TOKEN"

// Numeric Telegram chat ID authorized to receive the report.
#define BOM_TELEGRAM_CHAT_ID "REPLACE_WITH_TELEGRAM_CHAT_ID"
