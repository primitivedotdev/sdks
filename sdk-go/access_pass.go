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

	primitiveapi "github.com/primitivedotdev/sdks/sdk-go/v3/api"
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
	accessPassSafeSessionPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{3,63}$`)
	accessPassTokenPattern       = regexp.MustCompile(`\b(pit_v1_[A-Za-z0-9_-]{16,256})\b`)
	accessPassExactTokenPattern  = regexp.MustCompile(`^pit_v1_[A-Za-z0-9_-]{16,256}$`)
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
	Purpose      string            `json:"purpose,omitempty"`
	ProfileHint  string            `json:"profile_hint,omitempty"`
	MCPURL       string            `json:"mcp_url,omitempty"`
	ManageURL    string            `json:"manage_url,omitempty"`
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
	Purpose      string            `json:"purpose,omitempty"`
	ProfileHint  string            `json:"profile_hint,omitempty"`
	MCPURL       string            `json:"mcp_url,omitempty"`
	ManageURL    string            `json:"manage_url,omitempty"`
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
	Client       *Client
	Pass         AccessPassMetadata
	Reused       bool
	GrantSummary any
	Preview      any
	Guide        any
}

func defaultConfigDir(getenv func(string) string) string {
	if explicit := strings.TrimSpace(getenv(ConfigDirEnv)); explicit != "" {
		return explicit
	}
	if xdg := strings.TrimSpace(getenv("XDG_CONFIG_HOME")); xdg != "" {
		return filepath.Join(xdg, "primitive")
	}
	if runtime.GOOS == "windows" {
		if local := strings.TrimSpace(getenv("LOCALAPPDATA")); local != "" {
			return filepath.Join(local, "primitive")
		}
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
	if parsed.User != nil {
		return "", &AccessPassAuthError{Message: "Access Pass URL must not include embedded credentials."}
	}
	scheme := strings.ToLower(parsed.Scheme)
	host := strings.ToLower(parsed.Hostname())
	isLocal := host == "localhost" || host == "127.0.0.1" || host == "::1"
	if scheme != "https" && !(scheme == "http" && isLocal) {
		return "", &AccessPassAuthError{Message: "Access Pass URL must use https (or http only for localhost)."}
	}
	cleanPath := strings.TrimRight(parsed.Path, "/")
	lowerPath := strings.ToLower(cleanPath)
	const marker = "/v1/access/"
	var basePath string
	if idx := strings.Index(lowerPath, marker); idx != -1 {
		basePath = cleanPath[:idx+3]
	} else if lowerPath == "/v1" || strings.HasSuffix(lowerPath, "/v1") {
		basePath = cleanPath
	} else if cleanPath == "" || cleanPath == "/" {
		basePath = "/v1"
	} else {
		basePath = cleanPath + "/v1"
	}
	return fmt.Sprintf("%s://%s%s", scheme, parsed.Host, basePath), nil
}

func trimAccessPassWrappers(raw string) string {
	return strings.TrimRight(strings.TrimLeft(raw, `"'<>()`+"`["), `"'<>()`+"`].,;")
}

func extractURLWithToken(raw string) (string, string, bool) {
	for _, piece := range strings.Fields(raw) {
		cleaned := trimAccessPassWrappers(piece)
		lower := strings.ToLower(cleaned)
		if !strings.HasPrefix(lower, "http://") && !strings.HasPrefix(lower, "https://") {
			continue
		}
		parsed, err := url.Parse(cleaned)
		if err != nil {
			continue
		}
		const marker = "/v1/access/"
		idx := strings.Index(strings.ToLower(parsed.Path), marker)
		if idx == -1 {
			continue
		}
		remainder := parsed.Path[idx+len(marker):]
		token := strings.SplitN(remainder, "/", 2)[0]
		if accessPassExactTokenPattern.MatchString(token) {
			return cleaned, token, true
		}
	}
	return "", "", false
}

// ParseAccessPassTokenOrURL extracts the pit_v1_ token and API base URL from a presigned URL or token.
func ParseAccessPassTokenOrURL(input string, explicitBaseURL string) (string, string, error) {
	trimmed := strings.TrimSpace(input)
	if trimmed == "" {
		return "", "", &AccessPassAuthError{Message: "Provide a presigned Access Pass URL or pit_v1_ token."}
	}
	if matchedURL, token, ok := extractURLWithToken(trimmed); ok {
		inferred, err := validateAccessBaseURL(matchedURL)
		if err != nil {
			return "", "", err
		}
		if strings.TrimSpace(explicitBaseURL) != "" {
			override, err := validateAccessBaseURL(normalizeAccessBaseURL(explicitBaseURL))
			if err != nil {
				return "", "", err
			}
			return token, override, nil
		}
		return token, inferred, nil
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

func sanitizeSessionID(raw string) string {
	lower := strings.ToLower(strings.TrimSpace(raw))
	if accessPassSafeSessionPattern.MatchString(lower) {
		return lower
	}
	sum := sha256.Sum256([]byte(lower))
	return hex.EncodeToString(sum[:])[:32]
}

func isGlobalCLIAuthLocked(configDir string, now time.Time) bool {
	lockPath := filepath.Join(configDir, "cli-lock.json")
	info, err := os.Lstat(lockPath)
	if err != nil {
		return false
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return true
	}
	raw, err := os.ReadFile(lockPath)
	if err != nil {
		return true
	}
	var payload struct {
		Locked        bool   `json:"locked"`
		UnlockedUntil string `json:"unlocked_until"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return true
	}
	if !payload.Locked {
		return false
	}
	if strings.TrimSpace(payload.UnlockedUntil) != "" {
		if until, err := parsePassExpiry(strings.TrimSpace(payload.UnlockedUntil)); err == nil && until.After(now) {
			return false
		}
	}
	return true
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

	if explicit := strings.TrimSpace(getenv("PRIMITIVE_SESSION_ID")); explicit != "" {
		session := sanitizeSessionID(explicit)
		return filepath.Join(configDir, "agent-passes", "sessions", fmt.Sprintf("primitive-%s.json", session)), map[string]string{"kind": "session", "runtime": "primitive", "session": session}, nil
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
	extraVars := []struct {
		runtime string
		vars    []string
	}{
		{"antigravity", []string{"ANTIGRAVITY_CONVERSATION_ID", "ANTIGRAVITY_SESSION_ID"}},
		{"cursor", []string{"CURSOR_SESSION_ID", "CURSOR_TRACE_ID"}},
		{"windsurf", []string{"WINDSURF_SESSION_ID", "CODEIUM_SESSION_ID"}},
		{"gemini", []string{"GEMINI_SESSION_ID", "GEMINI_CLI_SESSION_ID"}},
		{"opencode", []string{"OPENCODE_SESSION_ID"}},
		{"agent", []string{"AIDER_SESSION_ID", "GOOSE_SESSION_ID", "AMP_THREAD_ID"}},
	}
	for _, entry := range extraVars {
		for _, v := range entry.vars {
			if raw := strings.TrimSpace(getenv(v)); raw != "" {
				session := sanitizeSessionID(raw)
				return filepath.Join(configDir, "agent-passes", "sessions", fmt.Sprintf("%s-%s.json", entry.runtime, session)), map[string]string{"kind": "session", "runtime": entry.runtime, "session": session}, nil
			}
		}
	}
	return filepath.Join(configDir, "agent-passes", "default.json"), map[string]string{"kind": "default"}, nil
}

func parsePassExpiry(raw string) (time.Time, error) {
	exp, err := time.Parse(time.RFC3339Nano, raw)
	if err != nil {
		exp, err = time.Parse(time.RFC3339, raw)
	}
	return exp, err
}

func assertPrivateRegularFile(path string) (bool, error) {
	info, err := os.Lstat(path)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return false, nil
		}
		return false, &AccessPassAuthError{Message: fmt.Sprintf("Could not inspect Access Pass file: %v", err)}
	}
	if info.Mode()&os.ModeSymlink != 0 || !info.Mode().IsRegular() {
		return true, &AccessPassAuthError{Message: fmt.Sprintf("Refusing to read Access Pass file at %s: expected a regular file.", path)}
	}
	if runtime.GOOS != "windows" && info.Mode().Perm()&0o077 != 0 {
		return true, &AccessPassAuthError{Message: fmt.Sprintf("Refusing to read Access Pass file at %s: permissions are too open (expected 0600).", path)}
	}
	return true, nil
}

func readPassRecord(path string) (*storedAccessPassRecord, bool, error) {
	exists, err := assertPrivateRegularFile(path)
	if err != nil || !exists {
		return nil, exists, err
	}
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
	if _, err := parsePassExpiry(rec.ExpiresAt); err != nil {
		return nil, true, &AccessPassAuthError{Message: "Saved Access Pass file has an invalid expires_at timestamp."}
	}
	validatedBase, err := validateAccessBaseURL(normalizeAccessBaseURL(rec.APIBaseURL))
	if err != nil {
		return nil, true, err
	}
	rec.APIBaseURL = validatedBase
	return &rec, true, nil
}

func ensurePrivateDir(dir string, stopAt string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	if runtime.GOOS == "windows" {
		return nil
	}
	stopAbs, _ := filepath.Abs(stopAt)
	current, err := filepath.Abs(dir)
	if err != nil {
		return err
	}
	for {
		info, err := os.Lstat(current)
		if err != nil {
			break
		}
		if info.Mode()&os.ModeSymlink != 0 {
			return &AccessPassAuthError{Message: fmt.Sprintf("Refusing to use symlinked Access Pass directory at %s.", current)}
		}
		_ = os.Chmod(current, 0o700)
		if stopAt == "" || current == stopAbs {
			break
		}
		parent := filepath.Dir(current)
		if parent == current {
			break
		}
		current = parent
	}
	return nil
}

func writePrivatePassAtomic(path string, rec *storedAccessPassRecord, privateRoot string) error {
	dir := filepath.Dir(path)
	if err := ensurePrivateDir(dir, privateRoot); err != nil {
		return err
	}
	if info, err := os.Lstat(path); err == nil && info.Mode()&os.ModeSymlink != 0 {
		return &AccessPassAuthError{Message: fmt.Sprintf("Refusing to overwrite symlinked Access Pass file at %s.", path)}
	}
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
	if runtime.GOOS != "windows" {
		if err := tmp.Chmod(0o600); err != nil {
			_ = tmp.Close()
			_ = os.Remove(tmpPath)
			return err
		}
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	if err := os.Rename(tmpPath, path); err != nil {
		_ = os.Remove(tmpPath)
		return err
	}
	if runtime.GOOS != "windows" {
		_ = os.Chmod(path, 0o600)
	}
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
		Purpose:      rec.Purpose,
		ProfileHint:  rec.ProfileHint,
		MCPURL:       rec.MCPURL,
		ManageURL:    strings.TrimSpace(rec.ManageURL),
		APIBaseURL:   normalizeAccessBaseURL(rec.APIBaseURL),
		ExpiresAt:    rec.ExpiresAt,
		SliceSummary: rec.SliceSummary,
		ClaimedAt:    rec.ClaimedAt,
		RevokedAt:    rec.RevokedAt,
		Binding:      rec.Binding,
	}
}

func deriveSliceSummary(data map[string]any, grantSummary map[string]any) string {
	if s, ok := data["slice_summary"].(string); ok && strings.TrimSpace(s) != "" {
		return strings.TrimSpace(s)
	}
	if grantSummary == nil {
		return ""
	}
	mailScope, ok := grantSummary["mail_scope"].(map[string]any)
	if !ok {
		return ""
	}
	kind, _ := mailScope["kind"].(string)
	if kind == "snapshot" {
		label, _ := mailScope["snapshot_label"].(string)
		label = strings.TrimSpace(label)
		if label == "" {
			label = "Frozen snapshot"
		}
		if countVal, ok := mailScope["snapshot_email_count"].(float64); ok {
			count := int(countVal)
			unit := "emails"
			if count == 1 {
				unit = "email"
			}
			return fmt.Sprintf("%s (%d %s)", label, count, unit)
		}
		return label
	}
	if kind == "org" {
		return "Organization mailboxes"
	}
	var parts []string
	if rawAddrs, ok := mailScope["addresses"].([]any); ok {
		var addrs []string
		for _, item := range rawAddrs {
			if s, ok := item.(string); ok && s != "" {
				addrs = append(addrs, s)
			}
		}
		if len(addrs) > 0 {
			parts = append(parts, strings.Join(addrs, ", "))
		}
	}
	if rawDoms, ok := mailScope["domains"].([]any); ok {
		var doms []string
		for _, item := range rawDoms {
			if s, ok := item.(string); ok && s != "" {
				doms = append(doms, s)
			}
		}
		if len(doms) > 0 {
			parts = append(parts, "domains: "+strings.Join(doms, ", "))
		}
	}
	if rawRules, ok := mailScope["rules"].([]any); ok && len(rawRules) > 0 {
		parts = append(parts, fmt.Sprintf("%d rule(s)", len(rawRules)))
	}
	return strings.Join(parts, "; ")
}

// ResolveAccessPassAuth resolves Primitive credentials from explicit key, active session Access Pass,
// PRIMITIVE_AGENT_PROFILE, or PRIMITIVE_API_KEY, failing closed when a bound pass is expired.
func ResolveAccessPassAuth(opts ResolveAccessPassOptions) (*ResolvedAccessPassAuth, error) {
	getenv := opts.Getenv
	if getenv == nil {
		getenv = os.Getenv
	}
	configDir := opts.ConfigDir
	if strings.TrimSpace(configDir) == "" {
		configDir = defaultConfigDir(getenv)
	}

	if key := strings.TrimSpace(opts.APIKey); key != "" {
		if strings.TrimSpace(opts.Profile) != "" {
			return nil, &AccessPassAuthError{Message: "Pass either APIKey or Profile, not both."}
		}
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
		if strings.TrimSpace(rec.RevokedAt) != "" {
			return nil, &AccessPassAuthError{Message: fmt.Sprintf("Access Pass %q for profile %q has been revoked.", rec.Label, explicitProfile)}
		}
		meta := passRecordToMetadata(rec)
		base := meta.APIBaseURL
		if strings.TrimSpace(opts.APIBaseURL) != "" {
			validated, err := validateAccessBaseURL(normalizeAccessBaseURL(opts.APIBaseURL))
			if err != nil {
				return nil, err
			}
			base = validated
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
		exists, err := assertPrivateRegularFile(connPath)
		if err != nil {
			return nil, err
		}
		if !exists {
			return nil, &AccessPassAuthError{Message: fmt.Sprintf("Connected agent profile %q is not saved on this machine.", agentProfile)}
		}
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
		if strings.TrimSpace(rec.RevokedAt) != "" {
			return nil, &AccessPassAuthError{Message: fmt.Sprintf("The bound Primitive Access Pass %q has been revoked. Request a fresh pass and reconnect.", rec.Label)}
		}
		meta := passRecordToMetadata(rec)
		base := meta.APIBaseURL
		if strings.TrimSpace(opts.APIBaseURL) != "" {
			validated, err := validateAccessBaseURL(normalizeAccessBaseURL(opts.APIBaseURL))
			if err != nil {
				return nil, err
			}
			base = validated
		}
		return &ResolvedAccessPassAuth{
			APIKey:     rec.APIKey,
			APIBaseURL: base,
			Source:     "agent-pass",
			Pass:       &meta,
		}, nil
	}

	if key := strings.TrimSpace(getenv("PRIMITIVE_API_KEY")); key != "" {
		nowFn := opts.Now
		if nowFn == nil {
			nowFn = time.Now
		}
		if isGlobalCLIAuthLocked(configDir, nowFn()) {
			return nil, &AccessPassAuthError{Message: "Global Primitive credentials are locked (`primitive lock` is active). Claim a scoped Access Pass with `primitive connect <url>`, or ask the user to run `primitive unlock` in their terminal."}
		}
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
	passRoot := filepath.Join(configDir, "agent-passes")

	token, targetBaseURL, err := ParseAccessPassTokenOrURL(tokenOrURL, opts.APIBaseURL)
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256([]byte(token))
	tokenHash := hex.EncodeToString(sum[:])
	cachePath := filepath.Join(passRoot, "claims", tokenHash+".json")
	var slotPath string
	binding := map[string]string{"kind": "default"}
	if !opts.SkipBind {
		slotPath, binding, err = resolvePassSlot(configDir, getenv, opts.Profile)
		if err != nil {
			return nil, err
		}
	}

	if cached, exists, err := readPassRecord(cachePath); err == nil && exists && strings.TrimSpace(cached.RevokedAt) == "" {
		effective := *cached
		if !opts.SkipBind {
			effective.Binding = binding
			if err := writePrivatePassAtomic(slotPath, &effective, passRoot); err != nil {
				return nil, err
			}
		}
		meta := passRecordToMetadata(&effective)
		clientOpts := opts.ClientOptions
		if clientOpts.APIBaseURL1 == "" {
			clientOpts.APIBaseURL1 = meta.APIBaseURL
		}
		if clientOpts.APIBaseURL2 == "" {
			clientOpts.APIBaseURL2 = meta.APIBaseURL
		}
		client, err := NewClientWithOptions(effective.APIKey, clientOpts)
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

	grantSummary, _ := data["grant_summary"].(map[string]any)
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
	expiresAt = strings.TrimSpace(expiresAt)
	if expiresAt == "" {
		expiresAt = nowTime.Add(4 * time.Hour).Format(time.RFC3339)
	} else if _, err := parsePassExpiry(expiresAt); err != nil {
		expiresAt = nowTime.Add(4 * time.Hour).Format(time.RFC3339)
	}
	passID, _ := data["pass_id"].(string)
	keyID, _ := data["key_id"].(string)
	label := ""
	if grantSummary != nil {
		label, _ = grantSummary["label"].(string)
	}
	if strings.TrimSpace(label) == "" {
		label, _ = data["label"].(string)
	}
	label = strings.TrimSpace(label)
	if label == "" {
		label = "Agent Pass"
	}
	mode := ""
	if grantSummary != nil {
		mode, _ = grantSummary["mode"].(string)
	}
	if strings.TrimSpace(mode) == "" {
		mode, _ = data["mode"].(string)
	}
	mode = strings.TrimSpace(mode)
	if mode == "" {
		mode = "read_only"
	}
	purpose, _ := data["purpose"].(string)
	if strings.TrimSpace(purpose) == "" && grantSummary != nil {
		purpose, _ = grantSummary["purpose"].(string)
	}
	profileHint, _ := data["profile_hint"].(string)
	mcpURL, _ := data["mcp_url"].(string)
	manageURL, _ := data["manage_url"].(string)
	sliceSummary := deriveSliceSummary(data, grantSummary)

	rec := &storedAccessPassRecord{
		Version:      1,
		AuthMethod:   "agent_pass",
		APIKey:       apiKey,
		APIBaseURL:   resolvedBase,
		PassID:       passID,
		KeyID:        keyID,
		Label:        label,
		Mode:         mode,
		Purpose:      strings.TrimSpace(purpose),
		ProfileHint:  strings.TrimSpace(profileHint),
		MCPURL:       strings.TrimSpace(mcpURL),
		ManageURL:    strings.TrimSpace(manageURL),
		ExpiresAt:    expiresAt,
		SliceSummary: sliceSummary,
		ClaimedAt:    nowTime.Format(time.RFC3339),
		TokenSHA256:  tokenHash,
		Binding:      binding,
	}
	if err := writePrivatePassAtomic(cachePath, rec, passRoot); err != nil {
		return nil, err
	}
	if !opts.SkipBind {
		if err := writePrivatePassAtomic(slotPath, rec, passRoot); err != nil {
			return nil, err
		}
	}

	meta := passRecordToMetadata(rec)
	clientOpts := opts.ClientOptions
	if clientOpts.APIBaseURL1 == "" {
		clientOpts.APIBaseURL1 = meta.APIBaseURL
	}
	if clientOpts.APIBaseURL2 == "" {
		clientOpts.APIBaseURL2 = meta.APIBaseURL
	}
	client, err := NewClientWithOptions(rec.APIKey, clientOpts)
	if err != nil {
		return nil, err
	}
	return &ClaimedAccessPass{
		Client:       client,
		Pass:         meta,
		Reused:       false,
		GrantSummary: grantSummary,
		Preview:      data["preview"],
		Guide:        data["guide"],
	}, nil
}
