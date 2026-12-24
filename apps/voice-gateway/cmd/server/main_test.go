package main

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gorilla/websocket"
)

func TestValidateSecrets(t *testing.T) {
	strongJWT, strongGateway := strings.Repeat("a", 64), strings.Repeat("b", 64)
	cases := []struct {
		name string
		cfg  GatewayConfig
		ok   bool
	}{
		{"strong secrets in production", GatewayConfig{AppEnv: "production", JWTSecret: strongJWT, InternalGatewaySecret: strongGateway}, true},
		{"dev secrets in development", GatewayConfig{AppEnv: "development", JWTSecret: devJWTSecret, InternalGatewaySecret: devGatewaySecret}, true},
		{"dev JWT secret in production", GatewayConfig{AppEnv: "production", JWTSecret: devJWTSecret, InternalGatewaySecret: strongGateway}, false},
		{"dev gateway secret in staging", GatewayConfig{AppEnv: "staging", JWTSecret: strongJWT, InternalGatewaySecret: devGatewaySecret}, false},
		{"dev secrets when APP_ENV is missing", GatewayConfig{JWTSecret: devJWTSecret, InternalGatewaySecret: devGatewaySecret}, false},
		{"short secret", GatewayConfig{AppEnv: "production", JWTSecret: "short", InternalGatewaySecret: strongGateway}, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if err := validateSecrets(tc.cfg); (err == nil) != tc.ok {
				t.Fatalf("validateSecrets() error = %v, want ok = %v", err, tc.ok)
			}
		})
	}
}

func TestLoadConfigWithoutSecretsIsRejected(t *testing.T) {
	for _, name := range []string{"APP_ENV", "JWT_SECRET", "INTERNAL_GATEWAY_SECRET"} {
		t.Setenv(name, "")
	}
	if validateSecrets(loadConfig()) == nil {
		t.Fatal("gateway must not start when secrets are not configured")
	}
}

func TestRememberTurn(t *testing.T) {
	history := rememberTurn(nil, []byte(`{"transcript":"I need a truck","replyText":"Where to?"}`))
	if len(history) != 2 || history[0] != (DialogueLine{"user", "I need a truck"}) || history[1] != (DialogueLine{"ai", "Where to?"}) {
		t.Fatalf("unexpected history: %v", history)
	}
	if got := rememberTurn(history, []byte(`{"error":"x"}`)); len(got) != 2 {
		t.Fatalf("a response without a reply must not be remembered: %v", got)
	}
	for i := 0; i < 20; i++ {
		history = rememberTurn(history, []byte(`{"transcript":"next","replyText":"ok"}`))
	}
	if len(history) != maxHistoryLines || history[0].Text != "next" {
		t.Fatalf("history must keep the latest %d lines, got %v", maxHistoryLines, history)
	}
}

func dialGateway(t *testing.T) *websocket.Conn {
	t.Helper()
	return dialGatewayWithAPI(t, "")
}

func dialGatewayWithAPI(t *testing.T, apiURL string) *websocket.Conn {
	t.Helper()
	secret := strings.Repeat("a", 64)
	server := httptest.NewServer(newGatewayMux(GatewayConfig{JWTSecret: secret, FreeDailyVoiceSec: 180, APIInternalURL: apiURL}, nil))
	t.Cleanup(server.Close)

	encode := base64.RawURLEncoding.EncodeToString
	signed := encode([]byte(`{"alg":"HS256"}`)) + "." + encode([]byte(`{"sub":"learner","sv":3,"exp":4000000000}`))
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(signed))

	url := "ws" + strings.TrimPrefix(server.URL, "http") + "/ws/voice?token=" + signed + "." + encode(mac.Sum(nil))
	conn, _, err := websocket.DefaultDialer.Dial(url, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.Close() })
	if msg := readMessage(t, conn); !strings.Contains(msg, `"ready"`) {
		t.Fatalf("expected ready, got %s", msg)
	}
	return conn
}

func readMessage(t *testing.T, conn *websocket.Conn) string {
	t.Helper()
	_, payload, err := conn.ReadMessage()
	if err != nil {
		t.Fatal(err)
	}
	return string(payload)
}

func TestOversizedFrameClosesTheConnection(t *testing.T) {
	conn := dialGateway(t)
	_ = conn.WriteMessage(websocket.BinaryMessage, make([]byte, maxAudioBytesPerTurn+1))
	if _, _, err := conn.ReadMessage(); !websocket.IsCloseError(err, websocket.CloseMessageTooBig) {
		t.Fatalf("expected close code 1009, got %v", err)
	}
}

func TestAudioOverTheTurnLimitIsRejectedButTheConnectionStaysOpen(t *testing.T) {
	conn := dialGateway(t)
	for i := 0; i < 2; i++ {
		if err := conn.WriteMessage(websocket.BinaryMessage, make([]byte, maxAudioBytesPerTurn*3/4)); err != nil {
			t.Fatal(err)
		}
	}
	if msg := readMessage(t, conn); !strings.Contains(msg, "AUDIO_TOO_LARGE") {
		t.Fatalf("expected AUDIO_TOO_LARGE, got %s", msg)
	}
	if err := conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"end"}`)); err != nil {
		t.Fatal(err)
	}
	if msg := readMessage(t, conn); !strings.Contains(msg, "EMPTY_AUDIO") {
		t.Fatalf("expected EMPTY_AUDIO, got %s", msg)
	}
}

func TestEndedSessionClosesTheConnection(t *testing.T) {
	received := make(chan map[string]any, 1)
	api := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var body map[string]any
		_ = json.NewDecoder(r.Body).Decode(&body)
		received <- body
		w.WriteHeader(http.StatusUnauthorized)
	}))
	t.Cleanup(api.Close)

	conn := dialGatewayWithAPI(t, api.URL)
	if err := conn.WriteMessage(websocket.BinaryMessage, make([]byte, 64)); err != nil {
		t.Fatal(err)
	}
	if err := conn.WriteMessage(websocket.TextMessage, []byte(`{"type":"end"}`)); err != nil {
		t.Fatal(err)
	}
	if msg := readMessage(t, conn); !strings.Contains(msg, "SESSION_ENDED") {
		t.Fatalf("expected SESSION_ENDED, got %s", msg)
	}
	if _, _, err := conn.ReadMessage(); err == nil {
		t.Fatal("the connection must be closed after the session ended")
	}
	if body := <-received; body["sessionVersion"] != float64(3) || body["userId"] != "learner" {
		t.Fatalf("the API must get the session version from the token, got %v", body)
	}
}
