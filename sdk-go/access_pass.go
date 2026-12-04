package primitive

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"

	primitiveapi "github.com/primitivedotdev/sdks/sdk-go/v2/api"
)

const (
	// AgentPassProfileEnv selects a named local Access Pass profile.
	AgentPassProfileEnv = "PRIMITIVE_AGENT_PASS_PROFILE"
	// AgentProfileEnv selects a named connected agent profile.
	AgentProfileEnv = "PRIMITIVE_AGENT_PROFILE"
	// ConfigDirEnv overrides the Primitive local config directory.
	ConfigDirEnv = "PRIMITIVE_CONFIG_DIR"
)

var (
	accessPassProfilePattern     = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,62}$`)
	accessPassSessionUUIDPattern = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	accessPassTokenPattern       = regexp.MustCompile(`\b(pit_v1_[A-Za-z0-9_-]{16,256})\b`)
	accessPassURLPattern         = regexp.MustCompile(`(?i)https?://[^\s"'<>]+?/v1/access/(pit_v1_[A-Za-z0-9_-]{16,256})(?:[/?#][^\s"'<>]*)?`)
)

// AccessPassAuthError is returned when Access Pass resolution or claiming fails closed.
type AccessPassAuthError struct {
	Message string
}

func (e *AccessPassAuthError) Error() string {
	return e.Message
}

// AccessPassMetadata holds non-secret metadata for a claimed Access Pass.
type AccessPassMetadata struct {
	PassID       string            `json:"pass_id,omitempty"`
	KeyID        string            `json:"key_id,omitempty"`
	Label        string            `json:"label"`
	Mode         string            `json:"mode"`
	APIBaseURL   string            `json:"api_base_url"`
	ExpiresAt    string            `json:"expires_at"`
	SliceSummary string            `json:"slice_summary,omitempty"`
	ClaimedAt    string            `json:"claimed_at"`
	RevokedAt    string            `json:"revoked_at,omitempty"`
	Binding      map[string]string `json:"binding,omitempty"`
}

type storedAccessPassRecord struct {
	Version      int               `json:"version"`
	AuthMethod   string            `json:"auth_method"`
	APIKey       string            `json:"api_key"`
	APIBaseURL   string            `json:"api_base_url"`
	PassID       string            `json:"pass_id,omitempty"`
	KeyID        string            `json:"key_id,omitempty"`
	Label        string            `json:"label"`
	Mode         string            `json:"mode"`
	ExpiresAt    string            `json:"expires_at"`
	SliceSummary string            `json:"slice_summary,omitempty"`
	ClaimedAt    string            `json:"claimed_at"`
	RevokedAt    string            `json:"revoked_at,omitempty"`
	TokenSHA256  string            `json:"token_sha256"`
	Binding      map[string]string `json:"binding,omitempty"`
}

// ResolvedAccessPassAuth is the resolved credential for an agent session.
type ResolvedAccessPassAuth struct {
	APIKey     string
	APIBaseURL string
	Source     string
	Pass       *AccessPassMetadata
}

// ResolveAccessPassOptions configures ResolveAccessPassAuth and NewClientFromSession.
type ResolveAccessPassOptions struct {
	APIKey     string
	APIBaseURL string
	ConfigDir  string
	Profile    string
	Getenv     func(string) string
	Now        func() time.Time
	ClientOpts ClientOptions
}

// ClaimAccessPassOptions configures ClaimAccessPass.
type ClaimAccessPassOptions struct {
	APIBaseURL    string
	ConfigDir     string
	Profile       string
	SkipBind      bool
	Getenv        func(string) string
	HTTPClient    *http.Client
	Now           func() time.Time
	ClientOptions ClientOptions
}

// ClaimedAccessPass is returned by ClaimAccessPass.
type ClaimedAccessPass struct {
	Client  *Client
	Pass    AccessPassMetadata
	Reused  bool
	Preview any
	Guide   any
}

func defaultConfigDir(getenv func(string) string) string {
	if explicit := strings.TrimSpace(getenv(ConfigDirEnv)); explicit != "" {
		return explicit
	}
	if runtime.GOOS == "windows" {
		if local := strings.TrimSpace(getenv("LOCALAPPDATA")); local != "" {
			return filepath.Join(local, "primitive")
		}
	}
	if xdg := strings.TrimSpace(getenv("XDG_CONFIG_HOME")); xdg != "" {
		return filepath.Join(xdg, "primitive")
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return filepath.Join(".", ".config", "primitive")
	}
	return filepath.Join(home, ".config", "primitive")
}

func normalizeAccessBaseURL(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return primitiveapi.DefaultAPIBaseURL2
	}
	return strings.TrimRight(trimmed, "/")
}

func validateAccessBaseURL(raw string) (string, error) {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Scheme == "" || parsed.Host == "" {
		return "", &AccessPassAuthError{Message: "Access Pass URL is not a valid URL."}
	}
	host := parsed.Hostname()
	isLocal := host == "localhost" || host == "127.0.0.1" || host == "::1"
	if parsed.Scheme != "https" && !(parsed.Scheme == "http" && isLocal) {
		return "", &AccessPassAuthError{Message: "Access Pass URL must use https (or http only for localhost)."}
	}
	return fmt.Sprintf("%s://%s/v1", parsed.Scheme, parsed.Host), nil
}

// ParseAccessPassTokenOrURL extracts the pit_v1_ token and API base URL from a presigned URL or token.
func ParseAccessPassTokenOrURL(input string, explicitBaseURL string) (string, string, error) {
	trimmed := strings.TrimSpace(input)
	if trimmed == "" {
		return "", "", &AccessPassAuthError{Message: "Provide a presigned Access Pass URL or pit_v1_ token."}
	}
	if m := accessPassURLPattern.FindStringSubmatch(trimmed); len(m) >= 2 {
		inferred, err := validateAccessBaseURL(m[0])
		if err != nil {
			return "", "", err
		}
		if strings.TrimSpace(explicitBaseURL) != "" {
			override, err := validateAccessBaseURL(normalizeAccessBaseURL(explicitBaseURL))
			if err != nil {
				return "", "", err
			}
			return m[1], override, nil
		}
		return m[1], inferred, nil
	}
	if m := accessPassTokenPattern.FindStringSubmatch(trimmed); len(m) >= 2 {
		if strings.TrimSpace(explicitBaseURL) != "" {
			override, err := validateAccessBaseURL(normalizeAccessBaseURL(explicitBaseURL))
			if err != nil {
				return "", "", err
			}
			return m[1], override, nil
		}
		return m[1], primitiveapi.DefaultAPIBaseURL2, nil
	}
	return "", "", &AccessPassAuthError{Message: "Input does not contain a valid Primitive Access Pass URL or pit_v1_ token."}
}

func resolvePassSlot(configDir string, getenv func(string) string, explicitProfile string) (string, map[string]string, error) {
	profile := strings.TrimSpace(explicitProfile)
	if profile == "" {
		profile = strings.TrimSpace(getenv(AgentPassProfileEnv))
	}
	if profile != "" {
		if !accessPassProfilePattern.MatchString(profile) {
			return "", nil, &AccessPassAuthError{Message: "Profile name contains unsupported characters."}
		}
		return filepath.Join(configDir, "agent-passes", "profiles", profile+".json"), map[string]string{"kind": "profile", "profile": profile}, nil
	}

	type candidate struct{ runtime, session string }
	var found []candidate
	if claude := strings.ToLower(strings.TrimSpace(getenv("CLAUDE_CODE_SESSION_ID"))); claude != "" && accessPassSessionUUIDPattern.MatchString(claude) {
		found = append(found, candidate{runtime: "claude", session: claude})
	}
	codexRaw := strings.TrimSpace(getenv("CODEX_THREAD_ID"))
	if codexRaw == "" {
		codexRaw = strings.TrimSpace(getenv("CODEX_SESSION_ID"))
	}
	if codex := strings.ToLower(codexRaw); codex != "" && accessPassSessionUUIDPattern.MatchString(codex) {
		found = append(found, candidate{runtime: "codex", session: codex})
	}
	if len(found) > 1 {
		return "", nil, &AccessPassAuthError{Message: fmt.Sprintf("Multiple coding sessions detected in environment. Set %s or pass Profile.", AgentPassProfileEnv)}
	}
	if len(found) == 1 {
		c := found[0]
		return filepath.Join(configDir, "agent-passes", "sessions", fmt.Sprintf("%s-%s.json", c.runtime, c.session)), map[string]string{"kind": "session", "runtime": c.runtime, "session": c.session}, nil
	}
	return filepath.Join(configDir, "agent-passes", "default.json"), map[string]string{"kind": "default"}, nil
}

func readPassRecord(path string) (*storedAccessPassRecord, bool, error) {
	data, err := os.ReadFile(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, false, nil
		}
		return nil, false, &AccessPassAuthError{Message: fmt.Sprintf("Could not read Access Pass file: %v", err)}
	}
	var rec storedAccessPassRecord
	if err := json.Unmarshal(data, &rec); err != nil {
		return nil, true, &AccessPassAuthError{Message: "Saved Access Pass file is not valid JSON."}
	}
	if rec.Version != 1 || rec.AuthMethod != "agent_pass" || strings.TrimSpace(rec.APIKey) == "" || strings.TrimSpace(rec.APIBaseURL) == "" || strings.TrimSpace(rec.ExpiresAt) == "" {
		return nil, true, &AccessPassAuthError{Message: "Saved Access Pass file is malformed."}
	}
	return &rec, true, nil
}

func isPassExpired(rec *storedAccessPassRecord, now time.Time) bool {
	if strings.TrimSpace(rec.RevokedAt) != "" {
		return true
	}
	exp, err := time.Parse(time.RFC3339Nano, rec.ExpiresAt)
	if err != nil {
		exp, err = time.Parse(time.RFC3339, rec.ExpiresAt)
		if err != nil {
			return true
		}
	}
	return !exp.After(now)
}

func writePrivatePassAtomic(path string, rec *storedAccessPassRecord) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	_ = os.Chmod(dir, 0o700)
	encoded, err := json.MarshalIndent(rec, "", "  ")
	if err != nil {
		return err
	}
	encoded = append(encoded, '\n')
	tmp, err := os.CreateTemp(dir, ".pass-*.tmp")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	if _, err := tmp.Write(encoded); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	if err := tmp.Chmod(0o600); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpPath)
		return err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	if err := os.Rename(tmpPath, path); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	_ = os.Chmod(path, 0o600)
	return nil
}

func passRecordToMetadata(rec *storedAccessPassRecord) AccessPassMetadata {
	label := rec.Label
	if label == "" {
		label = "Agent Pass"
	}
	mode := rec.Mode
	if mode == "" {
		mode = "read_only"
	}
	return AccessPassMetadata{
		PassID:       rec.PassID,
		KeyID:        rec.KeyID,
		Label:        label,
		Mode:         mode,
		APIBaseURL:   normalizeAccessBaseURL(rec.APIBaseURL),
		ExpiresAt:    rec.ExpiresAt,
		SliceSummary: rec.SliceSummary,
		ClaimedAt:    rec.ClaimedAt,
		RevokedAt:    rec.RevokedAt,
		Binding:      rec.Binding,
	}
}

// ResolveAccessPassAuth resolves Primitive credentials from explicit key, PRIMITIVE_API_KEY,
// active session Access Pass, or PRIMITIVE_AGENT_PROFILE, failing closed when a bound pass is expired.
func ResolveAccessPassAuth(opts ResolveAccessPassOptions) (*ResolvedAccessPassAuth, error) {
	getenv := opts.Getenv
	if getenv == nil {
		getenv = os.Getenv
	}
	nowFn := opts.Now
	if nowFn == nil {
		nowFn = time.Now
	}
	configDir := opts.ConfigDir
	if strings.TrimSpace(configDir) == "" {
		configDir = defaultConfigDir(getenv)
	}

	if key := strings.TrimSpace(opts.APIKey); key != "" {
		base := opts.APIBaseURL
		if base == "" {
			base = getenv("PRIMITIVE_API_BASE_URL")
		}
		return &ResolvedAccessPassAuth{
			APIKey:     key,
			APIBaseURL: normalizeAccessBaseURL(base),
			Source:     "explicit",
		}, nil
	}

	if key := strings.TrimSpace(getenv("PRIMITIVE_API_KEY")); key != "" {
		base := opts.APIBaseURL
		if base == "" {
			base = getenv("PRIMITIVE_API_BASE_URL")
		}
		return &ResolvedAccessPassAuth{
			APIKey:     key,
			APIBaseURL: normalizeAccessBaseURL(base),
			Source:     "env",
		}, nil
	}

	explicitProfile := strings.TrimSpace(opts.Profile)
	if explicitProfile == "" {
		explicitProfile = strings.TrimSpace(getenv(AgentPassProfileEnv))
	}
	if explicitProfile != "" {
		slotPath, _, err := resolvePassSlot(configDir, getenv, explicitProfile)
		if err != nil {
			return nil, err
		}
		rec, exists, err := readPassRecord(slotPath)
		if err != nil {
			return nil, err
		}
		if !exists {
			return nil, &AccessPassAuthError{Message: fmt.Sprintf("Access Pass profile %q is not saved on this machine.", explicitProfile)}
		}
		if isPassExpired(rec, nowFn()) {
			return nil, &AccessPassAuthError{Message: fmt.Sprintf("Access Pass %q for profile %q has expired or been revoked.", rec.Label, explicitProfile)}
		}
		meta := passRecordToMetadata(rec)
		base := meta.APIBaseURL
		if strings.TrimSpace(opts.APIBaseURL) != "" {
			base = normalizeAccessBaseURL(opts.APIBaseURL)
		}
		return &ResolvedAccessPassAuth{
			APIKey:     rec.APIKey,
			APIBaseURL: base,
			Source:     "agent-pass",
			Pass:       &meta,
		}, nil
	}

	if agentProfile := strings.TrimSpace(getenv(AgentProfileEnv)); agentProfile != "" {
		if !accessPassProfilePattern.MatchString(agentProfile) {
			return nil, &AccessPassAuthError{Message: "Connected agent profile name is invalid."}
		}
		connPath := filepath.Join(configDir, "agent-connections", "profiles", agentProfile, "connection.json")
		rawBytes, err := os.ReadFile(connPath)
		if err != nil {
			return nil, &AccessPassAuthError{Message: fmt.Sprintf("Connected agent profile %q is not saved on this machine.", agentProfile)}
		}
		var conn struct {
			APIKey     string `json:"api_key"`
			APIBaseURL string `json:"api_base_url"`
		}
		if err := json.Unmarshal(rawBytes, &conn); err != nil || strings.TrimSpace(conn.APIKey) == "" {
			return nil, &AccessPassAuthError{Message: fmt.Sprintf("Connected agent profile %q is malformed.", agentProfile)}
		}
		base := opts.APIBaseURL
		if strings.TrimSpace(base) == "" {
			base = conn.APIBaseURL
		}
		return &ResolvedAccessPassAuth{
			APIKey:     conn.APIKey,
			APIBaseURL: normalizeAccessBaseURL(base),
			Source:     "agent-profile",
		}, nil
	}

	slotPath, _, err := resolvePassSlot(configDir, getenv, "")
	if err != nil {
		return nil, err
	}
	rec, exists, err := readPassRecord(slotPath)
	if err != nil {
		return nil, err
	}
	if exists {
		if isPassExpired(rec, nowFn()) {
			return nil, &AccessPassAuthError{Message: fmt.Sprintf("The bound Primitive Access Pass %q has expired or been revoked. Request a fresh pass and reconnect.", rec.Label)}
		}
		meta := passRecordToMetadata(rec)
		base := meta.APIBaseURL
		if strings.TrimSpace(opts.APIBaseURL) != "" {
			base = normalizeAccessBaseURL(opts.APIBaseURL)
		}
		return &ResolvedAccessPassAuth{
			APIKey:     rec.APIKey,
			APIBaseURL: base,
			Source:     "agent-pass",
			Pass:       &meta,
		}, nil
	}

	return nil, &AccessPassAuthError{Message: "No Primitive API key or active Access Pass was found. Set PRIMITIVE_API_KEY or run `primitive connect <url>`."}
}

// NewClientFromSession creates a Client by auto-resolving credentials from the active agent session.
func NewClientFromSession(opts ResolveAccessPassOptions) (*Client, error) {
	resolved, err := ResolveAccessPassAuth(opts)
	if err != nil {
		return nil, err
	}
	clientOpts := opts.ClientOpts
	if clientOpts.APIBaseURL1 == "" {
		clientOpts.APIBaseURL1 = resolved.APIBaseURL
	}
	if clientOpts.APIBaseURL2 == "" {
		clientOpts.APIBaseURL2 = resolved.APIBaseURL
	}
	return NewClientWithOptions(resolved.APIKey, clientOpts)
}

// ClaimAccessPass claims a presigned Access Pass URL or pit_v1_ token with a 0600 local idempotency cache.
func ClaimAccessPass(ctx context.Context, tokenOrURL string, opts ClaimAccessPassOptions) (*ClaimedAccessPass, error) {
	getenv := opts.Getenv
	if getenv == nil {
		getenv = os.Getenv
	}
	nowFn := opts.Now
	if nowFn == nil {
		nowFn = time.Now
	}
	configDir := opts.ConfigDir
	if strings.TrimSpace(configDir) == "" {
		configDir = defaultConfigDir(getenv)
	}

	token, targetBaseURL, err := ParseAccessPassTokenOrURL(tokenOrURL, opts.APIBaseURL)
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256([]byte(token))
	tokenHash := hex.EncodeToString(sum[:])
	cachePath := filepath.Join(configDir, "agent-passes", "claims", tokenHash+".json")
	slotPath, binding, err := resolvePassSlot(configDir, getenv, opts.Profile)
	if err != nil {
		return nil, err
	}

	if cached, exists, err := readPassRecord(cachePath); err == nil && exists && !isPassExpired(cached, nowFn()) {
		if !opts.SkipBind {
			rebound := *cached
			rebound.Binding = binding
			if err := writePrivatePassAtomic(slotPath, &rebound); err != nil {
				return nil, err
			}
		}
		meta := passRecordToMetadata(cached)
		clientOpts := opts.ClientOptions
		clientOpts.APIBaseURL1 = meta.APIBaseURL
		clientOpts.APIBaseURL2 = meta.APIBaseURL
		client, err := NewClientWithOptions(cached.APIKey, clientOpts)
		if err != nil {
			return nil, err
		}
		return &ClaimedAccessPass{Client: client, Pass: meta, Reused: true}, nil
	}

	bodyBytes, err := json.Marshal(map[string]string{"token": token})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, targetBaseURL+"/access/claim", bytes.NewReader(bodyBytes))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json")

	httpClient := opts.HTTPClient
	if httpClient == nil {
		httpClient = &http.Client{Timeout: 30 * time.Second}
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		return nil, &AccessPassAuthError{Message: fmt.Sprintf("Could not claim Access Pass: %v", err)}
	}
	defer func() { _ = resp.Body.Close() }()
	respBody, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return nil, &AccessPassAuthError{Message: fmt.Sprintf("Could not read Access Pass response: %v", err)}
	}

	var envelope map[string]any
	_ = json.Unmarshal(respBody, &envelope)
	if resp.StatusCode >= 400 {
		msg := fmt.Sprintf("HTTP %d", resp.StatusCode)
		if errObj, ok := envelope["error"].(map[string]any); ok {
			if m, ok := errObj["message"].(string); ok && m != "" {
				msg = m
			}
		}
		return nil, &AccessPassAuthError{Message: fmt.Sprintf("Could not claim Access Pass: %s", msg)}
	}

	data := envelope
	if inner, ok := envelope["data"].(map[string]any); ok {
		data = inner
	}
	apiKey, _ := data["api_key"].(string)
	if strings.TrimSpace(apiKey) == "" {
		return nil, &AccessPassAuthError{Message: "Primitive returned an unexpected Access Pass claim response."}
	}

	resolvedBase := targetBaseURL
	if rawBase, ok := data["api_base_url"].(string); ok && strings.TrimSpace(rawBase) != "" {
		validated, err := validateAccessBaseURL(rawBase)
		if err != nil {
			return nil, err
		}
		resolvedBase = validated
	}
	nowTime := nowFn().UTC()
	expiresAt, _ := data["expires_at"].(string)
	if strings.TrimSpace(expiresAt) == "" {
		expiresAt = nowTime.Add(4 * time.Hour).Format(time.RFC3339)
	}
	passID, _ := data["pass_id"].(string)
	keyID, _ := data["key_id"].(string)
	label, _ := data["label"].(string)
	if label == "" {
		label = "Agent Pass"
	}
	mode, _ := data["mode"].(string)
	if mode == "" {
		mode = "read_only"
	}
	sliceSummary, _ := data["slice_summary"].(string)

	rec := &storedAccessPassRecord{
		Version:      1,
		AuthMethod:   "agent_pass",
		APIKey:       apiKey,
		APIBaseURL:   resolvedBase,
		PassID:       passID,
		KeyID:        keyID,
		Label:        label,
		Mode:         mode,
		ExpiresAt:    expiresAt,
		SliceSummary: sliceSummary,
		ClaimedAt:    nowTime.Format(time.RFC3339),
		TokenSHA256:  tokenHash,
		Binding:      binding,
	}
	if err := writePrivatePassAtomic(cachePath, rec); err != nil {
		return nil, err
	}
	if !opts.SkipBind {
		if err := writePrivatePassAtomic(slotPath, rec); err != nil {
			return nil, err
		}
	}

	meta := passRecordToMetadata(rec)
	clientOpts := opts.ClientOptions
	clientOpts.APIBaseURL1 = meta.APIBaseURL
	clientOpts.APIBaseURL2 = meta.APIBaseURL
	client, err := NewClientWithOptions(rec.APIKey, clientOpts)
	if err != nil {
		return nil, err
	}
	return &ClaimedAccessPass{
		Client:  client,
		Pass:    meta,
		Reused:  false,
		Preview: data["preview"],
		Guide:   data["guide"],
	}, nil
}
