package main

import (
	"strings"
	"testing"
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
