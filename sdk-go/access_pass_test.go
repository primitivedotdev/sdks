package primitive

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

const (
	testSessionUUID = "44444444-4444-4444-8444-444444444444"
	testPassToken   = "pit_v1_GoSdkTestToken1234567890abcdef"
)

func TestClaimAndResolveAccessPass(t *testing.T) {
	t.Parallel()

	calls := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.URL.Path != "/v1/access/claim" {
			t.Fatalf("unexpected path: %s", r.URL.Path)
		}
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"data": map[string]any{
				"api_key":       "pm_live_go_pass_123",
				"pass_id":       "pass_go_1",
				"key_id":        "key_go_1",
				"label":         "Go triage",
				"mode":          "read_only",
				"expires_at":    time.Now().UTC().Add(2 * time.Hour).Format(time.RFC3339),
				"slice_summary": "Needs reply (3 emails)",
			},
		})
	}))
	defer server.Close()

	configDir := t.TempDir()
	env := map[string]string{
		"CLAUDE_CODE_SESSION_ID": testSessionUUID,
		"PRIMITIVE_CONFIG_DIR":   configDir,
	}
	getenv := func(key string) string { return env[key] }

	presigned := server.URL + "/v1/access/" + testPassToken
	first, err := ClaimAccessPass(context.Background(), presigned, ClaimAccessPassOptions{
		ConfigDir:  configDir,
		Getenv:     getenv,
		HTTPClient: server.Client(),
	})
	if err != nil {
		t.Fatalf("first ClaimAccessPass failed: %v", err)
	}
	if first.Reused {
		t.Fatalf("expected first claim not to be reused")
	}
	if calls != 1 {
		t.Fatalf("expected 1 HTTP claim call, got %d", calls)
	}

	// Idempotent re-claim reuses the local 0600 cache.
	second, err := ClaimAccessPass(context.Background(), presigned, ClaimAccessPassOptions{
		ConfigDir:  configDir,
		Getenv:     getenv,
		HTTPClient: server.Client(),
	})
	if err != nil {
		t.Fatalf("second ClaimAccessPass failed: %v", err)
	}
	if !second.Reused || calls != 1 {
		t.Fatalf("expected second claim to reuse cache without extra HTTP call (reused=%v, calls=%d)", second.Reused, calls)
	}

	slotPath := filepath.Join(configDir, "agent-passes", "sessions", "claude-"+testSessionUUID+".json")
	info, err := os.Stat(slotPath)
	if err != nil {
		t.Fatalf("expected session pass file: %v", err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("expected 0600 permissions, got %o", info.Mode().Perm())
	}

	resolved, err := ResolveAccessPassAuth(ResolveAccessPassOptions{
		ConfigDir: configDir,
		Getenv:    getenv,
	})
	if err != nil {
		t.Fatalf("ResolveAccessPassAuth failed: %v", err)
	}
	if resolved.Source != "agent-pass" || resolved.APIKey != "pm_live_go_pass_123" {
		t.Fatalf("unexpected resolved auth: %+v", resolved)
	}

	if _, err := NewClientFromSession(ResolveAccessPassOptions{
		ConfigDir: configDir,
		Getenv:    getenv,
	}); err != nil {
		t.Fatalf("NewClientFromSession failed: %v", err)
	}

	// Expired pass must fail closed.
	_, err = ResolveAccessPassAuth(ResolveAccessPassOptions{
		ConfigDir: configDir,
		Getenv:    getenv,
		Now:       func() time.Time { return time.Now().Add(5 * time.Hour) },
	})
	var authErr *AccessPassAuthError
	if !errors.As(err, &authErr) {
		t.Fatalf("expected AccessPassAuthError on expired pass, got %v", err)
	}
}

func TestParseAccessPassRejectsInsecureURL(t *testing.T) {
	t.Parallel()
	_, _, err := ParseAccessPassTokenOrURL("http://example.com/v1/access/"+testPassToken, "")
	var authErr *AccessPassAuthError
	if !errors.As(err, &authErr) {
		t.Fatalf("expected AccessPassAuthError, got %v", err)
	}
}
