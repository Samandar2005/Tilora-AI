package main

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/gorilla/websocket"
	"github.com/redis/go-redis/v9"
)

const (
	maxAudioBytesPerTurn = 2 * 1024 * 1024 // 2 MB RAM cap per utterance, and per WebSocket frame
	defaultFreeVoiceSec  = 180             // 3 min/day free tier limit

	// Public placeholders committed to Git; only accepted when APP_ENV=development.
	devJWTSecret     = "tilora-dev-jwt-secret-change-in-prod"
	devGatewaySecret = "tilora-dev-gateway-secret-change-in-prod"
	minSecretLength  = 32
)

type TokenClaims struct {
	Sub    string `json:"sub"`
	IsPro  bool   `json:"isPro"`
	UILang string `json:"uiLang"`
	Exp    int64  `json:"exp"`
	// Passed on to the API, which knows whether the session has been ended since
	SessionVersion int `json:"sv"`
}

type ControlMessage struct {
	Type            string `json:"type"`
	ScenarioSlug    string `json:"scenarioSlug"`
	TargetAccent    string `json:"targetAccent"`
	MimeType        string `json:"mimeType"`
	ActiveSpeechSec int    `json:"activeSpeechSec"`
}

// DialogueLine is one earlier line of the conversation, as the API expects it.
type DialogueLine struct {
	Role string `json:"role"`
	Text string `json:"text"`
}

const maxHistoryLines = 12

// rememberTurn adds a finished turn to the connection's history and keeps only the latest lines.
func rememberTurn(history []DialogueLine, apiResponse []byte) []DialogueLine {
	var turn struct {
		Transcript string `json:"transcript"`
		ReplyText  string `json:"replyText"`
	}
	if json.Unmarshal(apiResponse, &turn) != nil || turn.Transcript == "" || turn.ReplyText == "" {
		return history
	}
	history = append(history, DialogueLine{"user", turn.Transcript}, DialogueLine{"ai", turn.ReplyText})
	if extra := len(history) - maxHistoryLines; extra > 0 {
		history = history[extra:]
	}
	return history
}

type GatewayConfig struct {
	AppEnv                string
	Port                  string
	JWTSecret             string
	InternalGatewaySecret string
	APIInternalURL        string
	RedisURL              string
	FreeDailyVoiceSec     int
}

func loadConfig() GatewayConfig {
	freeSec := defaultFreeVoiceSec
	if raw := os.Getenv("FREE_DAILY_VOICE_SEC"); raw != "" {
		if parsed, err := strconv.Atoi(raw); err == nil && parsed > 0 {
			freeSec = parsed
		}
	}
	port := os.Getenv("VOICE_GATEWAY_PORT")
	if port == "" {
		port = "8080"
	}
	apiURL := os.Getenv("API_INTERNAL_URL")
	if apiURL == "" {
		apiURL = "http://api:3000"
	}
	jwtSecret := os.Getenv("JWT_SECRET")
	if jwtSecret == "" {
		jwtSecret = devJWTSecret
	}
	gwSecret := os.Getenv("INTERNAL_GATEWAY_SECRET")
	if gwSecret == "" {
		gwSecret = devGatewaySecret
	}
	return GatewayConfig{
		AppEnv:                os.Getenv("APP_ENV"),
		Port:                  port,
		JWTSecret:             jwtSecret,
		InternalGatewaySecret: gwSecret,
		APIInternalURL:        strings.TrimRight(apiURL, "/"),
		RedisURL:              os.Getenv("REDIS_URL"),
		FreeDailyVoiceSec:     freeSec,
	}
}

// validateSecrets refuses the public dev secrets unless APP_ENV is explicitly "development",
// because anyone who has them can sign a valid PRO token.
func validateSecrets(cfg GatewayConfig) error {
	if cfg.AppEnv == "development" {
		return nil
	}
	for _, secret := range []struct{ name, value string }{
		{"JWT_SECRET", cfg.JWTSecret},
		{"INTERNAL_GATEWAY_SECRET", cfg.InternalGatewaySecret},
	} {
		if secret.value == devJWTSecret || secret.value == devGatewaySecret {
			return errors.New(secret.name + " is missing or still the public dev value")
		}
		if len(strings.TrimSpace(secret.value)) < minSecretLength {
			return errors.New(secret.name + " must be at least " + strconv.Itoa(minSecretLength) + " characters")
		}
	}
	return nil
}

func tashkentDateKey(now time.Time) string {
	uzt := time.FixedZone("Asia/Tashkent", 5*3600)
	return now.In(uzt).Format("2006-01-02")
}

func verifyTiloraJWT(token, secret string) (*TokenClaims, error) {
	parts := strings.Split(token, ".")
	if len(parts) != 3 {
		return nil, errors.New("malformed token")
	}

	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(parts[0] + "." + parts[1]))
	expectedSig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))

	if subtle.ConstantTimeCompare([]byte(parts[2]), []byte(expectedSig)) != 1 {
		return nil, errors.New("invalid token signature")
	}

	payloadBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return nil, err
	}

	var claims TokenClaims
	if err := json.Unmarshal(payloadBytes, &claims); err != nil {
		return nil, err
	}
	if claims.Sub == "" || claims.Exp <= time.Now().Unix() {
		return nil, errors.New("token expired")
	}
	return &claims, nil
}

// checkVoiceQuota is a cheap pre-check against the copy the API keeps in Redis. The API measures the
// audio and charges the quota itself, so this never records usage.
func checkVoiceQuota(ctx context.Context, rdb *redis.Client, userID string, isPro bool, freeLimit int) (bool, int, error) {
	if isPro || rdb == nil {
		return true, 999999, nil
	}
	key := "tilora:quota:" + tashkentDateKey(time.Now()) + ":" + userID
	val, err := rdb.HGet(ctx, key, "voiceSecUsed").Int()
	if err != nil && !errors.Is(err, redis.Nil) {
		return false, 0, err
	}
	remaining := freeLimit - val
	if remaining <= 0 {
		return false, 0, nil
	}
	return true, remaining, nil
}

var upgrader = websocket.Upgrader{
	ReadBufferSize:  16 * 1024,
	WriteBufferSize: 16 * 1024,
	CheckOrigin:     func(_ *http.Request) bool { return true },
}

func main() {
	cfg := loadConfig()
	if err := validateSecrets(cfg); err != nil {
		log.Fatalf("[VoiceGateway] Unsafe configuration, refusing to start: %v", err)
	}

	var rdb *redis.Client
	if cfg.RedisURL != "" {
		opt, err := redis.ParseURL(cfg.RedisURL)
		if err != nil {
			log.Fatalf("Invalid REDIS_URL: %v", err)
		}
		rdb = redis.NewClient(opt)
		if err := rdb.Ping(context.Background()).Err(); err != nil {
			log.Fatalf("Redis connection failed: %v", err)
		}
		log.Println("[VoiceGateway] Redis quota guard connected.")
	}

	log.Printf("[VoiceGateway] Listening on :%s (RAM-Only Audio Splitter & Quota Guard)", cfg.Port)
	if err := http.ListenAndServe(":"+cfg.Port, newGatewayMux(cfg, rdb)); err != nil {
		log.Fatal(err)
	}
}

func newGatewayMux(cfg GatewayConfig, rdb *redis.Client) *http.ServeMux {
	httpClient := &http.Client{
		Timeout: 30 * time.Second,
		Transport: &http.Transport{
			MaxIdleConns:        128,
			MaxIdleConnsPerHost: 128,
			IdleConnTimeout:     90 * time.Second,
		},
	}
	mux := http.NewServeMux()

	mux.HandleFunc("/health", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"status":"ok","service":"tilora-voice-gateway","storage":"ram-only"}`))
	})

	mux.HandleFunc("/ws/voice", func(w http.ResponseWriter, r *http.Request) {
		token := strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")
		if token == "" {
			token = r.URL.Query().Get("token")
		}
		claims, err := verifyTiloraJWT(token, cfg.JWTSecret)
		if err != nil {
			http.Error(w, "Unauthorized", http.StatusUnauthorized)
			return
		}

		allowed, remaining, err := checkVoiceQuota(r.Context(), rdb, claims.Sub, claims.IsPro, cfg.FreeDailyVoiceSec)
		if err != nil {
			http.Error(w, "Quota check error", http.StatusInternalServerError)
			return
		}
		if !allowed {
			http.Error(w, "Daily free voice limit reached (180s)", http.StatusTooManyRequests)
			return
		}

		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			log.Printf("[VoiceGateway] WS upgrade error: %v", err)
			return
		}
		defer conn.Close()
		// Refuse an oversized frame from its header, before its payload is read into RAM
		conn.SetReadLimit(maxAudioBytesPerTurn)

		_ = conn.WriteJSON(map[string]any{
			"type":              "ready",
			"voiceSecRemaining": remaining,
			"storage":           "ram-only",
		})

		// RAM-only audio accumulator (zero disk writes)
		var audioBuf bytes.Buffer
		scenarioSlug := "free-talk-daily"
		targetAccent := "US"
		mimeType := "audio/wav"
		history := []DialogueLine{}

		clearAudioBuf := func() {
			raw := audioBuf.Bytes()
			clear(raw)
			audioBuf.Reset()
		}
		defer clearAudioBuf()

		for {
			msgType, payload, err := conn.ReadMessage()
			if err != nil {
				break
			}

			if msgType == websocket.BinaryMessage {
				if audioBuf.Len()+len(payload) > maxAudioBytesPerTurn {
					clearAudioBuf()
					_ = conn.WriteJSON(map[string]string{
						"type":  "error",
						"error": "AUDIO_TOO_LARGE",
					})
					continue
				}
				audioBuf.Write(payload)
				continue
			}

			if msgType == websocket.TextMessage {
				var ctrl ControlMessage
				if err := json.Unmarshal(payload, &ctrl); err != nil {
					continue
				}

				switch ctrl.Type {
				case "start":
					clearAudioBuf()
					if ctrl.ScenarioSlug != "" && ctrl.ScenarioSlug != scenarioSlug {
						scenarioSlug = ctrl.ScenarioSlug
						history = []DialogueLine{}
					}
					if ctrl.TargetAccent == "US" || ctrl.TargetAccent == "UK" {
						targetAccent = ctrl.TargetAccent
					}
					if ctrl.MimeType != "" {
						mimeType = ctrl.MimeType
					}
				case "end":
					allowed, _, qErr := checkVoiceQuota(r.Context(), rdb, claims.Sub, claims.IsPro, cfg.FreeDailyVoiceSec)
					if qErr != nil || !allowed {
						clearAudioBuf()
						_ = conn.WriteJSON(map[string]string{
							"type":  "error",
							"error": "QUOTA_EXCEEDED",
						})
						continue
					}

					if audioBuf.Len() == 0 {
						_ = conn.WriteJSON(map[string]string{
							"type":  "error",
							"error": "EMPTY_AUDIO",
						})
						continue
					}

					speechSec := ctrl.ActiveSpeechSec
					if speechSec <= 0 {
						speechSec = 10
					}

					reqBody, _ := json.Marshal(map[string]any{
						"userId":          claims.Sub,
						"sessionVersion":  claims.SessionVersion,
						"scenarioSlug":    scenarioSlug,
						"audioBase64":     base64.StdEncoding.EncodeToString(audioBuf.Bytes()),
						"mimeType":        mimeType,
						"activeSpeechSec": speechSec,
						"targetAccent":    targetAccent,
						"history":         history,
					})
					// Wipe RAM audio immediately before outbound AI call completes
					clearAudioBuf()

					req, _ := http.NewRequestWithContext(
						r.Context(),
						http.MethodPost,
						cfg.APIInternalURL+"/api/v1/internal/voice-turn",
						bytes.NewReader(reqBody),
					)
					req.Header.Set("Content-Type", "application/json")
					req.Header.Set("X-Internal-Gateway-Secret", cfg.InternalGatewaySecret)

					resp, err := httpClient.Do(req)
					if err != nil {
						_ = conn.WriteJSON(map[string]string{"type": "error", "error": "API_UNREACHABLE"})
						continue
					}
					respBytes, _ := io.ReadAll(resp.Body)
					resp.Body.Close()

					if resp.StatusCode == http.StatusTooManyRequests {
						_ = conn.WriteJSON(map[string]string{"type": "error", "error": "QUOTA_EXCEEDED"})
						continue
					}
					if resp.StatusCode == http.StatusUnauthorized {
						// Password changed or account deleted: the token stays validly signed until it expires
						_ = conn.WriteJSON(map[string]string{"type": "error", "error": "SESSION_ENDED"})
						return
					}
					if resp.StatusCode >= 400 {
						_ = conn.WriteJSON(map[string]any{
							"type":   "error",
							"status": resp.StatusCode,
							"detail": string(respBytes),
						})
						continue
					}

					history = rememberTurn(history, respBytes)
					_ = conn.WriteMessage(websocket.TextMessage, respBytes)
				}
			}
		}
	})

	return mux
}
