package primitive

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"strings"

	"github.com/google/uuid"
	ht "github.com/ogen-go/ogen/http"
	primitiveapi "github.com/primitivedotdev/sdks/sdk-go/v3/api"
)

const (
	// PrimitiveReasonHeader explains why an agent or caller is accessing or acting on mail.
	PrimitiveReasonHeader = "X-Primitive-Reason"
	// PrimitiveRunIDHeader correlates Primitive API requests across one agent run.
	PrimitiveRunIDHeader = "X-Primitive-Run-Id"

	maxActivityReasonLength = 500
)

var activityRunIDRegex = regexp.MustCompile(`^[A-Za-z0-9._:/-]{1,128}$`)
var horizontalSpaceRegex = regexp.MustCompile(`[ \t]+`)

// ValidateActivityReason validates and normalizes an X-Primitive-Reason header value.
func ValidateActivityReason(raw string) (string, error) {
	if strings.ContainsAny(raw, "\r\n\x00") {
		return "", fmt.Errorf("reason must not contain newline or null control characters")
	}
	normalized := strings.Trim(horizontalSpaceRegex.ReplaceAllString(raw, " "), " \t")
	if normalized == "" {
		return "", fmt.Errorf("reason must not be empty")
	}
	for i := 0; i < len(normalized); i++ {
		b := normalized[i]
		if b < 0x20 || b > 0x7e {
			return "", fmt.Errorf("reason must contain only printable ASCII characters")
		}
	}
	if len(normalized) > maxActivityReasonLength {
		return "", fmt.Errorf("reason must be at most %d characters", maxActivityReasonLength)
	}
	return normalized, nil
}

// ValidateActivityRunID validates and normalizes an X-Primitive-Run-Id header value.
func ValidateActivityRunID(raw string) (string, error) {
	trimmed := strings.Trim(raw, " \t")
	if trimmed == "" || !activityRunIDRegex.MatchString(trimmed) {
		return "", fmt.Errorf("runID must be 1 to 128 characters matching [A-Za-z0-9._:/-]")
	}
	return trimmed, nil
}

type activityContextKey struct{}

type activityContextValue struct {
	reason      string
	runID       string
	clearReason bool
	clearRunID  bool
}

// WithActivityContext returns a derived context carrying validated X-Primitive-Reason
// and/or X-Primitive-Run-Id values. Empty strings preserve any existing value from ctx.
func WithActivityContext(ctx context.Context, reason string, runID string) (context.Context, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	existing, _ := ctx.Value(activityContextKey{}).(activityContextValue)
	next := existing
	if reason != "" {
		validated, err := ValidateActivityReason(reason)
		if err != nil {
			return nil, err
		}
		next.reason = validated
		next.clearReason = false
	}
	if runID != "" {
		validated, err := ValidateActivityRunID(runID)
		if err != nil {
			return nil, err
		}
		next.runID = validated
		next.clearRunID = false
	}
	return context.WithValue(ctx, activityContextKey{}, next), nil
}

// WithReason returns a derived context carrying a validated X-Primitive-Reason value.
func WithReason(ctx context.Context, reason string) (context.Context, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	validated, err := ValidateActivityReason(reason)
	if err != nil {
		return nil, err
	}
	existing, _ := ctx.Value(activityContextKey{}).(activityContextValue)
	existing.reason = validated
	existing.clearReason = false
	return context.WithValue(ctx, activityContextKey{}, existing), nil
}

// WithRunID returns a derived context carrying a validated X-Primitive-Run-Id value.
func WithRunID(ctx context.Context, runID string) (context.Context, error) {
	if ctx == nil {
		ctx = context.Background()
	}
	validated, err := ValidateActivityRunID(runID)
	if err != nil {
		return nil, err
	}
	existing, _ := ctx.Value(activityContextKey{}).(activityContextValue)
	existing.runID = validated
	existing.clearRunID = false
	return context.WithValue(ctx, activityContextKey{}, existing), nil
}

// WithoutReason returns a derived context that suppresses X-Primitive-Reason,
// clearing any client-level default or parent context value.
func WithoutReason(ctx context.Context) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	existing, _ := ctx.Value(activityContextKey{}).(activityContextValue)
	existing.reason = ""
	existing.clearReason = true
	return context.WithValue(ctx, activityContextKey{}, existing)
}

// WithoutRunID returns a derived context that suppresses X-Primitive-Run-Id,
// clearing any client-level default or parent context value.
func WithoutRunID(ctx context.Context) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}
	existing, _ := ctx.Value(activityContextKey{}).(activityContextValue)
	existing.runID = ""
	existing.clearRunID = true
	return context.WithValue(ctx, activityContextKey{}, existing)
}

func applyActivityHeadersToRequest(req *http.Request, defaultReason string, defaultRunID string) *http.Request {
	ctxVal, _ := req.Context().Value(activityContextKey{}).(activityContextValue)
	reason := ctxVal.reason
	if reason == "" && !ctxVal.clearReason {
		reason = defaultReason
	}
	runID := ctxVal.runID
	if runID == "" && !ctxVal.clearRunID {
		runID = defaultRunID
	}

	if reason == "" && runID == "" && !ctxVal.clearReason && !ctxVal.clearRunID {
		return req
	}

	cloned := req.Clone(req.Context())
	if ctxVal.clearReason {
		cloned.Header.Del(PrimitiveReasonHeader)
	} else if reason != "" && (ctxVal.reason != "" || cloned.Header.Get(PrimitiveReasonHeader) == "") {
		cloned.Header.Set(PrimitiveReasonHeader, reason)
	}
	if ctxVal.clearRunID {
		cloned.Header.Del(PrimitiveRunIDHeader)
	} else if runID != "" && (ctxVal.runID != "" || cloned.Header.Get(PrimitiveRunIDHeader) == "") {
		cloned.Header.Set(PrimitiveRunIDHeader, runID)
	}
	return cloned
}

type activityRoundTripper struct {
	base          http.RoundTripper
	defaultReason string
	defaultRunID  string
}

func (t *activityRoundTripper) RoundTrip(req *http.Request) (*http.Response, error) {
	return t.base.RoundTrip(applyActivityHeadersToRequest(req, t.defaultReason, t.defaultRunID))
}

type activityHTClient struct {
	base          ht.Client
	defaultReason string
	defaultRunID  string
}

func (c *activityHTClient) Do(req *http.Request) (*http.Response, error) {
	return c.base.Do(applyActivityHeadersToRequest(req, c.defaultReason, c.defaultRunID))
}

func wrapActivityHTClient(base ht.Client, validReason string, validRunID string) ht.Client {
	if base == nil {
		base = http.DefaultClient
	}
	return &activityHTClient{
		base:          base,
		defaultReason: validReason,
		defaultRunID:  validRunID,
	}
}

// ActivityTransport wraps an http.RoundTripper to automatically attach client-default
// and context-scoped X-Primitive-Reason and X-Primitive-Run-Id headers.
func ActivityTransport(base http.RoundTripper, defaultReason string, defaultRunID string) (http.RoundTripper, error) {
	var validReason string
	var validRunID string
	var err error
	if defaultReason != "" {
		validReason, err = ValidateActivityReason(defaultReason)
		if err != nil {
			return nil, err
		}
	}
	if defaultRunID != "" {
		validRunID, err = ValidateActivityRunID(defaultRunID)
		if err != nil {
			return nil, err
		}
	}
	if base == nil {
		base = http.DefaultTransport
	}
	return &activityRoundTripper{
		base:          base,
		defaultReason: validReason,
		defaultRunID:  validRunID,
	}, nil
}

// ActivityHTTPClient returns a shallow clone of base (or a new http.Client if base is nil)
// whose Transport attaches X-Primitive-Reason and X-Primitive-Run-Id headers.
func ActivityHTTPClient(base *http.Client, defaultReason string, defaultRunID string) (*http.Client, error) {
	var cloned http.Client
	if base != nil {
		cloned = *base
	}
	rt, err := ActivityTransport(cloned.Transport, defaultReason, defaultRunID)
	if err != nil {
		return nil, err
	}
	cloned.Transport = rt
	return &cloned, nil
}

type activityAPI interface {
	CreateThreadActivity(ctx context.Context, request *primitiveapi.CreateThreadActivityInput, params primitiveapi.CreateThreadActivityParams) (primitiveapi.CreateThreadActivityRes, error)
	CreateEmailActivity(ctx context.Context, request *primitiveapi.CreateEmailActivityInput, params primitiveapi.CreateEmailActivityParams) (primitiveapi.CreateEmailActivityRes, error)
	UpdateThreadActivity(ctx context.Context, request *primitiveapi.UpdateThreadActivityInput, params primitiveapi.UpdateThreadActivityParams) (primitiveapi.UpdateThreadActivityRes, error)
	GetThreadTimeline(ctx context.Context, params primitiveapi.GetThreadTimelineParams) (primitiveapi.GetThreadTimelineRes, error)
	ListOrgMailActivity(ctx context.Context, params primitiveapi.ListOrgMailActivityParams) (primitiveapi.ListOrgMailActivityRes, error)
	ListMailActivityActors(ctx context.Context, params primitiveapi.ListMailActivityActorsParams) (primitiveapi.ListMailActivityActorsRes, error)
}

// ActivityResource provides typed access to verified mail activity events and
// agent-reported thread work logs.
type ActivityResource struct {
	api activityAPI
}

func newActivityResource(apiClient any) *ActivityResource {
	if client, ok := apiClient.(activityAPI); ok {
		return &ActivityResource{api: client}
	}
	return &ActivityResource{}
}

func (r *ActivityResource) requireAPI() (activityAPI, error) {
	if r == nil || r.api == nil {
		return nil, fmt.Errorf("activity API client is not configured on this Client")
	}
	return r.api, nil
}

// LogThread records or upserts an agent work activity on a thread.
func (r *ActivityResource) LogThread(
	ctx context.Context,
	threadID uuid.UUID,
	input *primitiveapi.CreateThreadActivityInput,
	idempotencyKey string,
) (*primitiveapi.CreateThreadActivityResult, error) {
	if input == nil {
		return nil, fmt.Errorf("input is required")
	}
	apiClient, err := r.requireAPI()
	if err != nil {
		return nil, err
	}
	params := primitiveapi.CreateThreadActivityParams{ID: threadID}
	if idempotencyKey != "" {
		params.IdempotencyKey = primitiveapi.NewOptString(idempotencyKey)
	}
	res, err := apiClient.CreateThreadActivity(ctx, input, params)
	if err != nil {
		return nil, err
	}
	switch v := res.(type) {
	case *primitiveapi.CreateThreadActivityOK:
		return &v.Data, nil
	case *primitiveapi.CreateThreadActivityCreated:
		return &v.Data, nil
	case *primitiveapi.CreateThreadActivityBadRequest:
		return nil, apiErrorFromErrorResponse(http.StatusBadRequest, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.CreateThreadActivityUnauthorized:
		return nil, apiErrorFromErrorResponse(http.StatusUnauthorized, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.CreateThreadActivityForbidden:
		return nil, apiErrorFromErrorResponse(http.StatusForbidden, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.CreateThreadActivityNotFound:
		return nil, apiErrorFromErrorResponse(http.StatusNotFound, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.CreateThreadActivityConflict:
		return nil, apiErrorFromErrorResponse(http.StatusConflict, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ErrorResponseHeaders:
		return nil, headerError(http.StatusTooManyRequests, *v)
	case *primitiveapi.CreateThreadActivityInternalServerError:
		return nil, apiErrorFromErrorResponse(http.StatusInternalServerError, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.CreateThreadActivityServiceUnavailable:
		return nil, apiErrorFromErrorResponse(http.StatusServiceUnavailable, primitiveapi.ErrorResponse(*v))
	default:
		return nil, fmt.Errorf("unexpected response type %T from CreateThreadActivity", res)
	}
}

// LogEmail records or upserts an agent work activity anchored to an inbound email.
func (r *ActivityResource) LogEmail(
	ctx context.Context,
	emailID uuid.UUID,
	input *primitiveapi.CreateEmailActivityInput,
	idempotencyKey string,
) (*primitiveapi.CreateThreadActivityResult, error) {
	if input == nil {
		return nil, fmt.Errorf("input is required")
	}
	apiClient, err := r.requireAPI()
	if err != nil {
		return nil, err
	}
	params := primitiveapi.CreateEmailActivityParams{ID: emailID}
	if idempotencyKey != "" {
		params.IdempotencyKey = primitiveapi.NewOptString(idempotencyKey)
	}
	res, err := apiClient.CreateEmailActivity(ctx, input, params)
	if err != nil {
		return nil, err
	}
	switch v := res.(type) {
	case *primitiveapi.CreateEmailActivityOK:
		return &v.Data, nil
	case *primitiveapi.CreateEmailActivityCreated:
		return &v.Data, nil
	case *primitiveapi.CreateEmailActivityBadRequest:
		return nil, apiErrorFromErrorResponse(http.StatusBadRequest, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.CreateEmailActivityUnauthorized:
		return nil, apiErrorFromErrorResponse(http.StatusUnauthorized, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.CreateEmailActivityForbidden:
		return nil, apiErrorFromErrorResponse(http.StatusForbidden, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.CreateEmailActivityNotFound:
		return nil, apiErrorFromErrorResponse(http.StatusNotFound, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.CreateEmailActivityConflict:
		return nil, apiErrorFromErrorResponse(http.StatusConflict, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ErrorResponseHeaders:
		return nil, headerError(http.StatusTooManyRequests, *v)
	case *primitiveapi.CreateEmailActivityInternalServerError:
		return nil, apiErrorFromErrorResponse(http.StatusInternalServerError, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.CreateEmailActivityServiceUnavailable:
		return nil, apiErrorFromErrorResponse(http.StatusServiceUnavailable, primitiveapi.ErrorResponse(*v))
	default:
		return nil, fmt.Errorf("unexpected response type %T from CreateEmailActivity", res)
	}
}

// Update modifies an existing thread activity entry.
func (r *ActivityResource) Update(
	ctx context.Context,
	threadID uuid.UUID,
	activityID uuid.UUID,
	input *primitiveapi.UpdateThreadActivityInput,
) (*primitiveapi.UpdateThreadActivityResult, error) {
	if input == nil {
		return nil, fmt.Errorf("input is required")
	}
	apiClient, err := r.requireAPI()
	if err != nil {
		return nil, err
	}
	res, err := apiClient.UpdateThreadActivity(ctx, input, primitiveapi.UpdateThreadActivityParams{
		ID:         threadID,
		ActivityID: activityID,
	})
	if err != nil {
		return nil, err
	}
	switch v := res.(type) {
	case *primitiveapi.UpdateThreadActivityOK:
		return &v.Data, nil
	case *primitiveapi.UpdateThreadActivityBadRequest:
		return nil, apiErrorFromErrorResponse(http.StatusBadRequest, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.UpdateThreadActivityUnauthorized:
		return nil, apiErrorFromErrorResponse(http.StatusUnauthorized, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.UpdateThreadActivityForbidden:
		return nil, apiErrorFromErrorResponse(http.StatusForbidden, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.UpdateThreadActivityNotFound:
		return nil, apiErrorFromErrorResponse(http.StatusNotFound, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.UpdateThreadActivityConflict:
		return nil, apiErrorFromErrorResponse(http.StatusConflict, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ErrorResponseHeaders:
		return nil, headerError(http.StatusTooManyRequests, *v)
	case *primitiveapi.UpdateThreadActivityInternalServerError:
		return nil, apiErrorFromErrorResponse(http.StatusInternalServerError, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.UpdateThreadActivityServiceUnavailable:
		return nil, apiErrorFromErrorResponse(http.StatusServiceUnavailable, primitiveapi.ErrorResponse(*v))
	default:
		return nil, fmt.Errorf("unexpected response type %T from UpdateThreadActivity", res)
	}
}

// Timeline reads the unified verified mail activity and agent work timeline for a thread.
func (r *ActivityResource) Timeline(
	ctx context.Context,
	params primitiveapi.GetThreadTimelineParams,
) (*primitiveapi.ThreadTimelineResult, error) {
	apiClient, err := r.requireAPI()
	if err != nil {
		return nil, err
	}
	res, err := apiClient.GetThreadTimeline(ctx, params)
	if err != nil {
		return nil, err
	}
	switch v := res.(type) {
	case *primitiveapi.GetThreadTimelineOK:
		return &v.Data, nil
	case *primitiveapi.GetThreadTimelineBadRequest:
		return nil, apiErrorFromErrorResponse(http.StatusBadRequest, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.GetThreadTimelineUnauthorized:
		return nil, apiErrorFromErrorResponse(http.StatusUnauthorized, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.GetThreadTimelineForbidden:
		return nil, apiErrorFromErrorResponse(http.StatusForbidden, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.GetThreadTimelineNotFound:
		return nil, apiErrorFromErrorResponse(http.StatusNotFound, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ErrorResponseHeaders:
		return nil, headerError(http.StatusTooManyRequests, *v)
	case *primitiveapi.GetThreadTimelineInternalServerError:
		return nil, apiErrorFromErrorResponse(http.StatusInternalServerError, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.GetThreadTimelineServiceUnavailable:
		return nil, apiErrorFromErrorResponse(http.StatusServiceUnavailable, primitiveapi.ErrorResponse(*v))
	default:
		return nil, fmt.Errorf("unexpected response type %T from GetThreadTimeline", res)
	}
}

// List searches verified mail actions and agent work records across scoped threads.
func (r *ActivityResource) List(
	ctx context.Context,
	params primitiveapi.ListOrgMailActivityParams,
) (*primitiveapi.OrgMailActivityResult, error) {
	if params.Format.Set && params.Format.Value == primitiveapi.ListOrgMailActivityFormatCsv {
		return nil, fmt.Errorf("Client.Activity.List returns parsed JSON; to export CSV, call GET /v1/activity/mail?format=csv directly or use `primitive activity list --format csv`")
	}
	apiClient, err := r.requireAPI()
	if err != nil {
		return nil, err
	}
	res, err := apiClient.ListOrgMailActivity(ctx, params)
	if err != nil {
		return nil, err
	}
	switch v := res.(type) {
	case *primitiveapi.ListOrgMailActivityOK:
		return &v.Data, nil
	case *primitiveapi.ListOrgMailActivityBadRequest:
		return nil, apiErrorFromErrorResponse(http.StatusBadRequest, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ListOrgMailActivityUnauthorized:
		return nil, apiErrorFromErrorResponse(http.StatusUnauthorized, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ListOrgMailActivityForbidden:
		return nil, apiErrorFromErrorResponse(http.StatusForbidden, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ErrorResponseHeaders:
		return nil, headerError(http.StatusTooManyRequests, *v)
	case *primitiveapi.ListOrgMailActivityInternalServerError:
		return nil, apiErrorFromErrorResponse(http.StatusInternalServerError, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ListOrgMailActivityServiceUnavailable:
		return nil, apiErrorFromErrorResponse(http.StatusServiceUnavailable, primitiveapi.ErrorResponse(*v))
	default:
		return nil, fmt.Errorf("unexpected response type %T from ListOrgMailActivity", res)
	}
}

// Actors lists deployed agents, keys, functions, apps, and members with mail activity rollups.
func (r *ActivityResource) Actors(
	ctx context.Context,
	params primitiveapi.ListMailActivityActorsParams,
) (*primitiveapi.MailActivityActorsResult, error) {
	apiClient, err := r.requireAPI()
	if err != nil {
		return nil, err
	}
	res, err := apiClient.ListMailActivityActors(ctx, params)
	if err != nil {
		return nil, err
	}
	switch v := res.(type) {
	case *primitiveapi.ListMailActivityActorsOK:
		return &v.Data, nil
	case *primitiveapi.ListMailActivityActorsBadRequest:
		return nil, apiErrorFromErrorResponse(http.StatusBadRequest, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ListMailActivityActorsUnauthorized:
		return nil, apiErrorFromErrorResponse(http.StatusUnauthorized, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ListMailActivityActorsForbidden:
		return nil, apiErrorFromErrorResponse(http.StatusForbidden, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ErrorResponseHeaders:
		return nil, headerError(http.StatusTooManyRequests, *v)
	case *primitiveapi.ListMailActivityActorsInternalServerError:
		return nil, apiErrorFromErrorResponse(http.StatusInternalServerError, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ListMailActivityActorsServiceUnavailable:
		return nil, apiErrorFromErrorResponse(http.StatusServiceUnavailable, primitiveapi.ErrorResponse(*v))
	default:
		return nil, fmt.Errorf("unexpected response type %T from ListMailActivityActors", res)
	}
}
