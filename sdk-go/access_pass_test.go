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
				"api_key":      "pm_live_go_pass_123",
				"key_id":       "key_go_1",
				"key_prefix":   "pm_live_go",
				"org_id":       "org_go_1",
				"mcp_url":      "https://www.primitive.dev/mcp",
				"manage_url":   "https://on.primitive.dev/passes/pass_go_1",
				"profile_hint": "go-triage",
				"purpose":      "Triage urgent replies",
				"expires_at":   time.Now().UTC().Add(2 * time.Hour).Format(time.RFC3339),
				"grant_summary": map[string]any{
					"mode":        "read_only",
					"label":       "Go triage",
					"purpose":     "Triage urgent replies",
					"permissions": []string{"mail:read"},
					"mail_scope": map[string]any{
						"kind":                 "snapshot",
						"addresses":            []string{},
						"domains":              []string{},
						"rules":                []string{"snap_1"},
						"snapshot_id":          "snap_1",
						"snapshot_label":       "Needs reply",
						"snapshot_email_count": 3,
					},
					"can":                   []string{"Read mail"},
					"cannot":                []string{"Send mail"},
					"rate_limit_per_minute": 60,
				},
				"guide":   "Guide",
				"preview": map[string]any{"total_matched": 3, "recent_emails": []any{}},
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
	if first.Pass.Label != "Go triage" || first.Pass.SliceSummary != "Needs reply (3 emails)" || first.Pass.Purpose != "Triage urgent replies" || first.Pass.ManageURL != "https://on.primitive.dev/passes/pass_go_1" {
		t.Fatalf("unexpected claimed pass metadata: %+v", first.Pass)
	}
	if calls != 1 {
		t.Fatalf("expected 1 HTTP claim call, got %d", calls)
	}

	// Idempotent re-claim reuses the local 0600 cache even past initial local expires_at.
	second, err := ClaimAccessPass(context.Background(), presigned, ClaimAccessPassOptions{
		ConfigDir:  configDir,
		Getenv:     getenv,
		HTTPClient: server.Client(),
		Now:        func() time.Time { return time.Now().Add(5 * time.Hour) },
	})
	if err != nil {
		t.Fatalf("second ClaimAccessPass failed: %v", err)
	}
	if !second.Reused || calls != 1 || second.Pass.ManageURL != "https://on.primitive.dev/passes/pass_go_1" {
		t.Fatalf("expected second claim to reuse cache without extra HTTP call (reused=%v, calls=%d, manage_url=%q)", second.Reused, calls, second.Pass.ManageURL)
	}

	slotPath := filepath.Join(configDir, "agent-passes", "sessions", "claude-"+testSessionUUID+".json")
	info, err := os.Stat(slotPath)
	if err != nil {
		t.Fatalf("expected session pass file: %v", err)
	}
	if info.Mode().Perm() != 0o600 {
		t.Fatalf("expected 0600 permissions, got %o", info.Mode().Perm())
	}

	// Session pass takes precedence over ambient PRIMITIVE_API_KEY and fails closed on expiry.
	envWithKey := map[string]string{
		"CLAUDE_CODE_SESSION_ID": testSessionUUID,
		"PRIMITIVE_CONFIG_DIR":   configDir,
		"PRIMITIVE_API_KEY":      "prim_ambient_ignored",
	}
	getenvWithKey := func(key string) string { return envWithKey[key] }

	resolved, err := ResolveAccessPassAuth(ResolveAccessPassOptions{
		ConfigDir: configDir,
		Getenv:    getenvWithKey,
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

	// A pass past its initial local expires_at still resolves to the bound pass
	// (so server-side extensions keep working) and never falls back to PRIMITIVE_API_KEY.
	resolvedPastLocal, err := ResolveAccessPassAuth(ResolveAccessPassOptions{
		ConfigDir: configDir,
		Getenv:    getenvWithKey,
		Now:       func() time.Time { return time.Now().Add(5 * time.Hour) },
	})
	if err != nil {
		t.Fatalf("expected bound pass to stay selected past initial local expiry, got %v", err)
	}
	if resolvedPastLocal.Source != "agent-pass" || resolvedPastLocal.APIKey != "pm_live_go_pass_123" {
		t.Fatalf("unexpected resolved auth past local expiry: %+v", resolvedPastLocal)
	}
}

func TestParseAccessPassRejectsInsecureURL(t *testing.T) {
	t.Parallel()
	_, _, err := ParseAccessPassTokenOrURL("http://example.com/v1/access/"+testPassToken, "")
	var authErr *AccessPassAuthError
	if !errors.As(err, &authErr) {
		t.Fatalf("expected AccessPassAuthError, got %v", err)
	}
	tok, base, err := ParseAccessPassTokenOrURL("`https://www.primitive.dev/api/v1/access/"+testPassToken+"`", "")
	if err != nil || tok != testPassToken || base != "https://www.primitive.dev/api/v1" {
		t.Fatalf("expected /api/v1 preservation, got tok=%q base=%q err=%v", tok, base, err)
	}
}
