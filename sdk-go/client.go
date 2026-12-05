package primitive

import (
	"context"
	"fmt"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	ht "github.com/ogen-go/ogen/http"
	primitiveapi "github.com/primitivedotdev/sdks/sdk-go/v3/api"
)

var emailRegex = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)
var displayEmailRegex = regexp.MustCompile(`^.+<[^\s@]+@[^\s@]+\.[^\s@]+>$`)

const (
	maxFromHeaderLength = 998
	maxToHeaderLength   = 320
)

type sendAPI interface {
	SendEmail(ctx context.Context, request *primitiveapi.SendMailInput, params primitiveapi.SendEmailParams) (primitiveapi.SendEmailRes, error)
	ReplyToEmail(ctx context.Context, request *primitiveapi.ReplyInput, params primitiveapi.ReplyToEmailParams) (primitiveapi.ReplyToEmailRes, error)
	SemanticSearch(ctx context.Context, request *primitiveapi.SemanticSearchInput, params primitiveapi.SemanticSearchParams) (primitiveapi.SemanticSearchRes, error)
}

type SendThread struct {
	InReplyTo  string
	References []string
}

type SendAttachment = primitiveapi.SendMailAttachment

type SendParams struct {
	From           string
	To             string
	Subject        string
	BodyText       string
	BodyHTML       string
	Thread         *SendThread
	Wait           *bool
	WaitTimeoutMs  int
	IdempotencyKey string
	// ScheduledAt is an optional future execution time. When set, the
	// send is recorded with status "scheduled" and executed at the
	// requested time instead of immediately. Server-enforced bounds:
	// strictly in the future, at most 30 days out. Incompatible with
	// Wait (a scheduled send resolves after this request completes).
	// Reschedule via RescheduleSentEmail; cancel via CancelSentEmail
	// on the generated client.
	ScheduledAt time.Time
}

// ReplyParams is the input shape for [Client.Reply].
//
// Recipients (To), subject ("Re: <parent>"), and threading headers
// (In-Reply-To, References) are derived server-side from the inbound
// row referenced by the email's ID. Subject overrides are not
// supported because Gmail's Conversation View needs both a References
// match and a normalized-subject match to thread, and a custom
// subject silently breaks that.
type ReplyParams struct {
	BodyText    string
	BodyHTML    string
	From        string
	Attachments []SendAttachment
	Wait        *bool
}

type ForwardParams struct {
	To             string
	BodyText       string
	Subject        string
	From           string
	IdempotencyKey string
	// ScheduledAt is an optional future execution time, forwarded
	// through to the underlying send. Same semantics and
	// server-enforced bounds as SendParams.ScheduledAt.
	ScheduledAt time.Time
}

// SendIdempotencyKeySource says how the idempotency key of a replayed
// send was derived.
type SendIdempotencyKeySource = primitiveapi.SendMailIdempotencyReplayKeySource

const (
	// SendIdempotencyKeySourceExplicit: the request carried an idempotency key.
	SendIdempotencyKeySourceExplicit = primitiveapi.SendMailIdempotencyReplayKeySourceExplicit
	// SendIdempotencyKeySourceAutoContent: the request carried no key, so the
	// API derived one from the request content (recipients included) and a
	// fixed 5-minute window.
	SendIdempotencyKeySourceAutoContent = primitiveapi.SendMailIdempotencyReplayKeySourceAutoContent
	// SendIdempotencyKeySourceFunctionTrigger: a keyless send made by a
	// Function; the key came from the content, the Function and the email
	// or event that invoked it.
	SendIdempotencyKeySourceFunctionTrigger = primitiveapi.SendMailIdempotencyReplayKeySourceFunctionTrigger
)

// DedupReasonParentAlreadyReplied is the SendResult.DedupReason of a
// keyless reply answered with the reply its parent email already has.
const DedupReasonParentAlreadyReplied = "parent_already_replied"

// DedupReasonContentHashMatch is the SendResult.DedupReason of a send
// whose idempotency key matched an earlier send.
const DedupReasonContentHashMatch = "content_hash_match"

// SendIdempotency says why a send was answered with an existing send
// instead of being made. It is set on SendResult only when
// IdempotentReplay is true: nothing was sent for that request.
type SendIdempotency struct {
	// Replayed is always true.
	Replayed  bool
	KeySource SendIdempotencyKeySource
	// OriginalSentEmailID is the send this request collapsed onto. Same
	// value as SendResult.ID.
	OriginalSentEmailID string
	// OriginalCreatedAt is when that send was created. Nil when the API
	// did not report it.
	OriginalCreatedAt *time.Time
	// WindowSeconds is the length of the content window (300) when an
	// auto_content key matched on content. Nil for explicit and
	// function_trigger keys, which have no window, and for a keyless
	// reply matched because its parent already has a reply.
	WindowSeconds *int
}

type SendResult struct {
	ID       string
	Status   primitiveapi.SentEmailStatus
	QueueID  primitiveapi.NilString
	Accepted []string
	Rejected []string
	// ClientIdempotencyKey and RequestID are null when a replayed send
	// was stored without one.
	ClientIdempotencyKey primitiveapi.NilString
	RequestID            primitiveapi.NilString
	ContentHash          string
	// IdempotentReplay is true when the response replays a previously
	// recorded send keyed by ClientIdempotencyKey (same key, same
	// canonical payload). False on a fresh send and on gate-denied
	// responses.
	IdempotentReplay bool
	// Idempotency is set only when IdempotentReplay is true. It says how
	// the key that matched was derived and which earlier send answered
	// this request.
	Idempotency *SendIdempotency
	// DedupReason says why the response was a replay: "content_hash_match"
	// or "parent_already_replied". Empty on a fresh send.
	DedupReason      string
	DeliveryStatus   primitiveapi.OptDeliveryStatus
	SMTPResponseCode primitiveapi.OptNilInt
	SMTPResponseText primitiveapi.OptString
	// ScheduledAt echoes the requested execution time on a
	// "scheduled" response. Unset on immediate sends.
	ScheduledAt primitiveapi.OptDateTime
}

type APIError struct {
	StatusCode int
	Code       string
	Message    string
	RetryAfter *int
	// RateLimit holds the rejecting limiter's ratelimit-* headers on a
	// 429. Nil on other statuses, and on a 429 that carried none of them.
	RateLimit *RateLimit
	Gates     []primitiveapi.GateDenial
	RequestID string
	Details   *primitiveapi.ErrorResponseErrorDetails
	Payload   any
}

// RateLimit is the ratelimit-* headers on a 429. They describe the limiter
// that rejected the request (the API limit, a send cap, or a per-resource
// limit) with that limiter's own window, so Limit and Policy can differ from
// the API budget that successful responses report. Each field is nil when its
// header is absent: some limiters report only a wait, in Retry-After.
type RateLimit struct {
	// Limit is ratelimit-limit: the rejecting limiter's limit.
	Limit *int
	// Remaining is ratelimit-remaining: requests left in that limiter.
	Remaining *int
	// Reset is ratelimit-reset: Unix time in seconds when that limiter resets.
	Reset *int
	// Policy is ratelimit-policy: that limiter as "limit;w=seconds".
	Policy *string
}

func optIntPtr(v primitiveapi.OptInt) *int {
	if value, ok := v.Get(); ok {
		return &value
	}
	return nil
}

// headerError maps an error response that carries headers. Retry-After is
// kept on any status that sends it; the ratelimit-* headers only on a 429.
func headerError(status int, v primitiveapi.ErrorResponseHeaders) *APIError {
	if status == 429 {
		return rateLimitedError(v)
	}
	err := apiErrorFromErrorResponse(status, v.Response)
	err.RetryAfter = optIntPtr(v.RetryAfter)
	return err
}

// rateLimitedError maps a 429 with its Retry-After and ratelimit-* headers.
func rateLimitedError(v primitiveapi.ErrorResponseHeaders) *APIError {
	err := apiErrorFromErrorResponse(429, v.Response)
	err.RetryAfter = optIntPtr(v.RetryAfter)
	rateLimit := RateLimit{
		Limit:     optIntPtr(v.RatelimitLimit),
		Remaining: optIntPtr(v.RatelimitRemaining),
		Reset:     optIntPtr(v.RatelimitReset),
	}
	if policy, ok := v.RatelimitPolicy.Get(); ok && policy != "" {
		rateLimit.Policy = &policy
	}
	if rateLimit != (RateLimit{}) {
		err.RateLimit = &rateLimit
	}
	return err
}

func (e *APIError) Error() string {
	if e == nil {
		return ""
	}
	return e.Message
}

// Client is the high-level Primitive SDK client. Internally it
// constructs two generated clients (one per host) and routes each
// operation to the right one so customers don't have to think about
// the host split:
//   - api / Host 1 (DefaultAPIBaseURL1, "https://www.primitive.dev/api/v1"):
//     every operation except attachment-capable message sends.
//   - apiSend / Host 2 (DefaultAPIBaseURL2, "https://api.primitive.dev/v1"):
//     /send-mail and /emails/{id}/reply, with a larger request body cap
//     to support attachment sends and replies.
type Client struct {
	Events   *EventsResource
	Activity *ActivityResource
	api      sendAPI
	apiSend  sendAPI
}

// ClientOptions configures a NewClient call. Both base URLs default
// to the production hosts and only need overriding for internal
// staging/local testing. The overrides are not part of the publicly-
// documented SDK surface.
type ClientOptions struct {
	// APIBaseURL1 overrides the primary API host. Empty = production default.
	APIBaseURL1 string
	// APIBaseURL2 overrides the attachments-supporting send host. Empty = production default.
	APIBaseURL2 string
	// Reason sets a default X-Primitive-Reason header on every request made by this client.
	// Per-request overrides can be passed via WithReason or WithActivityContext.
	Reason string
	// RunID sets a default X-Primitive-Run-Id header on every request made by this client.
	// Per-request overrides can be passed via WithRunID or WithActivityContext.
	RunID string
	// HTTPClient optionally supplies the underlying *http.Client whose transport is
	// wrapped to propagate X-Primitive-Reason and X-Primitive-Run-Id headers.
	HTTPClient *http.Client
	// Extra options forwarded to both underlying ogen clients (TLS, HTTP
	// client, telemetry middleware, etc.).
	Extra []primitiveapi.ClientOption
}

func NewClient(apiKey string, opts ...primitiveapi.ClientOption) (*Client, error) {
	return NewClientWithOptions(apiKey, ClientOptions{Extra: opts})
}

// NewClientWithOptions builds a Client with explicit base-URL overrides.
// Prefer NewClient unless you are running against staging or local.
func NewClientWithOptions(apiKey string, options ClientOptions) (*Client, error) {
	tokenSource := primitiveapi.NewStaticTokenSource(apiKey, "")

	baseURL1 := options.APIBaseURL1
	if baseURL1 == "" {
		baseURL1 = primitiveapi.DefaultAPIBaseURL1
	}
	baseURL2 := options.APIBaseURL2
	if baseURL2 == "" {
		baseURL2 = primitiveapi.DefaultAPIBaseURL2
	}

	var validReason string
	var validRunID string
	if options.Reason != "" {
		var err error
		validReason, err = ValidateActivityReason(options.Reason)
		if err != nil {
			return nil, err
		}
	}
	if options.RunID != "" {
		var err error
		validRunID, err = ValidateActivityRunID(options.RunID)
		if err != nil {
			return nil, err
		}
	}

	clientOpts := make([]primitiveapi.ClientOption, 0, len(options.Extra)+2)
	if options.HTTPClient != nil {
		clientOpts = append(clientOpts, primitiveapi.WithClient(options.HTTPClient))
	}
	clientOpts = append(clientOpts, options.Extra...)
	clientOpts = append(clientOpts, primitiveapi.WithClientWrapper(func(base ht.Client) ht.Client {
		return wrapActivityHTClient(base, validReason, validRunID)
	}))

	apiClient, err := primitiveapi.NewClient(baseURL1, tokenSource, clientOpts...)
	if err != nil {
		return nil, err
	}
	apiSendClient, err := primitiveapi.NewClient(baseURL2, tokenSource, clientOpts...)
	if err != nil {
		return nil, err
	}

	return &Client{
		api:      apiClient,
		apiSend:  apiSendClient,
		Events:   newEventsResource(apiClient),
		Activity: newActivityResource(apiClient),
	}, nil
}

// NewClientFromAPI wraps a customer-supplied generated client. Useful
// for tests where the customer wants full control over the underlying
// HTTP layer. The same client is used for both host-1 and host-2
// operations; the caller is responsible for ensuring it points at a
// host that can serve both shapes (typically only happens in tests
// against a mock).
func NewClientFromAPI(apiClient sendAPI) *Client {
	return &Client{
		api:      apiClient,
		apiSend:  apiClient,
		Events:   newEventsResource(apiClient),
		Activity: newActivityResource(apiClient),
	}
}

func validateAddressHeader(field string, value string) error {
	valueLength := len(strings.TrimSpace(value))
	maxLength := maxToHeaderLength
	if field == "from" {
		maxLength = maxFromHeaderLength
	}
	if valueLength < 3 {
		return fmt.Errorf("%s must be at least 3 characters", field)
	}
	if valueLength > maxLength {
		return fmt.Errorf("%s must be at most %d characters", field, maxLength)
	}
	return nil
}

func validateEmailAddress(field string, value string) error {
	if !emailRegex.MatchString(value) && !displayEmailRegex.MatchString(value) {
		return fmt.Errorf("%s must be a valid email address", field)
	}
	return nil
}

func validateSendParams(params SendParams) error {
	if err := validateAddressHeader("from", params.From); err != nil {
		return err
	}
	if err := validateAddressHeader("to", params.To); err != nil {
		return err
	}
	if err := validateEmailAddress("to", params.To); err != nil {
		return err
	}
	if strings.TrimSpace(params.Subject) == "" {
		return fmt.Errorf("subject must be a non-empty string")
	}
	if params.BodyText == "" && params.BodyHTML == "" {
		return fmt.Errorf("one of body text or body html is required")
	}
	if params.WaitTimeoutMs != 0 && (params.WaitTimeoutMs < 1000 || params.WaitTimeoutMs > 30000) {
		return fmt.Errorf("wait timeout ms must be between 1000 and 30000")
	}
	// Time-window bounds (future, <= 30 days) are left to the server so
	// a skewed client clock can't reject a valid request; the structural
	// incompatibility below is clock-independent.
	if !params.ScheduledAt.IsZero() && params.Wait != nil && *params.Wait {
		return fmt.Errorf("wait cannot be combined with scheduled at (a scheduled send resolves after this request completes)")
	}
	return nil
}

func validateForwardParams(params ForwardParams) error {
	if err := validateEmailAddress("to", params.To); err != nil {
		return err
	}
	if params.From != "" {
		if err := validateEmailAddress("from", params.From); err != nil {
			return err
		}
	}
	if params.Subject != "" && strings.TrimSpace(params.Subject) == "" {
		return fmt.Errorf("subject must be a non-empty string")
	}
	return nil
}

func apiErrorFromErrorResponse(status int, response primitiveapi.ErrorResponse) *APIError {
	err := &APIError{
		StatusCode: status,
		Code:       string(response.Error.Code),
		Message:    response.Error.Message,
		Payload:    response,
	}
	if len(response.Error.Gates) > 0 {
		err.Gates = append([]primitiveapi.GateDenial(nil), response.Error.Gates...)
	}
	if requestID, ok := response.Error.RequestID.Get(); ok {
		err.RequestID = requestID
	}
	if details, ok := response.Error.Details.Get(); ok {
		copied := details
		err.Details = &copied
	}
	return err
}

func mapReplyError(res primitiveapi.ReplyToEmailRes) error {
	switch v := res.(type) {
	case *primitiveapi.ReplyToEmailBadRequest:
		return apiErrorFromErrorResponse(400, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ReplyToEmailUnauthorized:
		return headerError(401, primitiveapi.ErrorResponseHeaders(*v))
	case *primitiveapi.ReplyToEmailForbidden:
		return apiErrorFromErrorResponse(403, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ReplyToEmailNotFound:
		return apiErrorFromErrorResponse(404, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ReplyToEmailConflict:
		return apiErrorFromErrorResponse(409, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ReplyToEmailGone:
		return apiErrorFromErrorResponse(410, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ReplyToEmailUnprocessableEntity:
		return apiErrorFromErrorResponse(422, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.ReplyToEmailTooManyRequests:
		return headerError(429, primitiveapi.ErrorResponseHeaders(*v))
	case *primitiveapi.ReplyToEmailInternalServerError:
		return headerError(500, primitiveapi.ErrorResponseHeaders(*v))
	case *primitiveapi.ReplyToEmailBadGateway:
		return headerError(502, primitiveapi.ErrorResponseHeaders(*v))
	case *primitiveapi.ReplyToEmailServiceUnavailable:
		return headerError(503, primitiveapi.ErrorResponseHeaders(*v))
	case *primitiveapi.ReplyToEmailGatewayTimeout:
		return headerError(504, primitiveapi.ErrorResponseHeaders(*v))
	default:
		return &APIError{
			Message: fmt.Sprintf("primitive API reply failed: %T", res),
			Payload: res,
		}
	}
}

func mapSendError(res primitiveapi.SendEmailRes) error {
	switch v := res.(type) {
	case *primitiveapi.SendEmailBadRequest:
		return apiErrorFromErrorResponse(400, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.SendEmailUnauthorized:
		return headerError(401, primitiveapi.ErrorResponseHeaders(*v))
	case *primitiveapi.SendEmailForbidden:
		return apiErrorFromErrorResponse(403, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.SendEmailConflict:
		return apiErrorFromErrorResponse(409, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.SendEmailGone:
		return apiErrorFromErrorResponse(410, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.SendEmailUnprocessableEntity:
		return apiErrorFromErrorResponse(422, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.SendEmailTooManyRequests:
		return headerError(429, primitiveapi.ErrorResponseHeaders(*v))
	case *primitiveapi.SendEmailInternalServerError:
		return headerError(500, primitiveapi.ErrorResponseHeaders(*v))
	case *primitiveapi.SendEmailBadGateway:
		return headerError(502, primitiveapi.ErrorResponseHeaders(*v))
	case *primitiveapi.SendEmailServiceUnavailable:
		return headerError(503, primitiveapi.ErrorResponseHeaders(*v))
	case *primitiveapi.SendEmailGatewayTimeout:
		return headerError(504, primitiveapi.ErrorResponseHeaders(*v))
	default:
		return &APIError{
			Message: fmt.Sprintf("primitive API send failed: %T", res),
			Payload: res,
		}
	}
}

// SemanticSearchResponse is the hand-written return type from
// [Client.SemanticSearch]. Mirrors the server's success envelope (data
// + meta) without the boolean success flag, since errors surface as Go
// errors instead.
type SemanticSearchResponse struct {
	Data []primitiveapi.SemanticSearchResult
	Meta primitiveapi.SemanticSearchMeta
}

// SemanticSearch runs a semantic / hybrid / keyword search across
// received and sent mail (POST /v1/semantic-search on the search host).
// Returns ranked rows; each row carries matched fields, a match-centered
// excerpt, and an additive score breakdown. See
// [primitiveapi.SemanticSearchInput] for request fields and
// [primitiveapi.SemanticSearchResult] for the row shape.
//
// Requires the Pro plan and the semantic_search_enabled entitlement;
// callers without them receive an [APIError] with Status: 403.
func (c *Client) SemanticSearch(ctx context.Context, request *primitiveapi.SemanticSearchInput) (SemanticSearchResponse, error) {
	var zero SemanticSearchResponse

	if c == nil || c.apiSend == nil {
		return zero, fmt.Errorf("client is not configured")
	}
	if request == nil {
		return zero, fmt.Errorf("request is required")
	}

	// /v1/semantic-search lives on the same worker host as /send-mail,
	// reachable through the host-2 client (apiSend). The host swap is
	// internal; callers don't see or configure it.
	res, err := c.apiSend.SemanticSearch(ctx, request, primitiveapi.SemanticSearchParams{})
	if err != nil {
		return zero, err
	}

	switch v := res.(type) {
	case *primitiveapi.SemanticSearchOK:
		return SemanticSearchResponse{Data: v.Data, Meta: v.Meta}, nil
	default:
		return zero, mapSemanticSearchError(res)
	}
}

func mapSemanticSearchError(res primitiveapi.SemanticSearchRes) error {
	switch v := res.(type) {
	case *primitiveapi.SemanticSearchBadRequest:
		return apiErrorFromErrorResponse(400, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.SemanticSearchUnauthorized:
		return headerError(401, primitiveapi.ErrorResponseHeaders(*v))
	case *primitiveapi.SemanticSearchForbidden:
		return apiErrorFromErrorResponse(403, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.SemanticSearchTooManyRequests:
		return headerError(429, primitiveapi.ErrorResponseHeaders(*v))
	case *primitiveapi.SemanticSearchInternalServerError:
		return apiErrorFromErrorResponse(500, primitiveapi.ErrorResponse(*v))
	case *primitiveapi.SemanticSearchServiceUnavailable:
		return apiErrorFromErrorResponse(503, primitiveapi.ErrorResponse(*v))
	default:
		return &APIError{
			Message: fmt.Sprintf("primitive API semantic-search failed: %T", res),
			Payload: res,
		}
	}
}

// Send sends an outbound email. The request remains open until Primitive's
// downstream SMTP transaction completes, so callers should pass a context with
// a deadline long enough for SMTP delivery, typically 30-60 seconds.
func (c *Client) Send(ctx context.Context, params SendParams) (SendResult, error) {
	var zero SendResult

	if c == nil || c.api == nil {
		return zero, fmt.Errorf("client is not configured")
	}
	if err := validateSendParams(params); err != nil {
		return zero, err
	}

	request := &primitiveapi.SendMailInput{
		From:    params.From,
		To:      params.To,
		Subject: params.Subject,
	}
	if params.BodyText != "" {
		request.BodyText = primitiveapi.NewOptString(params.BodyText)
	}
	if params.BodyHTML != "" {
		request.BodyHTML = primitiveapi.NewOptString(params.BodyHTML)
	}
	if params.Thread != nil {
		if params.Thread.InReplyTo != "" {
			request.InReplyTo = primitiveapi.NewOptString(params.Thread.InReplyTo)
		}
		if len(params.Thread.References) > 0 {
			request.References = params.Thread.References
		}
	}
	if params.Wait != nil {
		request.Wait = primitiveapi.NewOptBool(*params.Wait)
	}
	if params.WaitTimeoutMs != 0 {
		request.WaitTimeoutMs = primitiveapi.NewOptInt(params.WaitTimeoutMs)
	}
	if !params.ScheduledAt.IsZero() {
		request.ScheduledAt = primitiveapi.NewOptDateTime(params.ScheduledAt)
	}

	apiParams := primitiveapi.SendEmailParams{}
	if params.IdempotencyKey != "" {
		apiParams.IdempotencyKey = primitiveapi.NewOptString(params.IdempotencyKey)
	}

	// /send-mail routes to the host-2 (attachments-supporting) client so
	// large attachment sends work without the customer thinking about
	// the host split. The send body shape is identical on both hosts.
	res, err := c.apiSend.SendEmail(ctx, request, apiParams)
	if err != nil {
		return zero, err
	}

	switch v := res.(type) {
	case *primitiveapi.SendEmailOKHeaders:
		return mapSendMailResult(v.Response.Data), nil
	default:
		return zero, mapSendError(res)
	}
}

// mapSendMailResult converts the generated SendMailResult shape into
// the hand-written SendResult exposed to callers. Shared between Send
// and Reply because both endpoints return the same envelope; keeping
// it in one place avoids the kind of drift Greptile caught when
// IdempotentReplay was added on the server but missed in the Go copy
// sites.
func mapSendMailResult(data primitiveapi.SendMailResult) SendResult {
	var idempotency *SendIdempotency
	if replay, ok := data.Idempotency.Get(); ok {
		idempotency = &SendIdempotency{
			Replayed:            replay.Replayed,
			KeySource:           replay.KeySource,
			OriginalSentEmailID: replay.OriginalSentEmailID.String(),
		}
		if createdAt, ok := replay.OriginalCreatedAt.Get(); ok {
			idempotency.OriginalCreatedAt = &createdAt
		}
		if window, ok := replay.WindowSeconds.Get(); ok {
			idempotency.WindowSeconds = &window
		}
	}
	return SendResult{
		ID:                   data.ID,
		Status:               data.Status,
		QueueID:              data.QueueID,
		Accepted:             data.Accepted,
		Rejected:             data.Rejected,
		ClientIdempotencyKey: data.ClientIdempotencyKey,
		RequestID:            data.RequestID,
		ContentHash:          data.ContentHash,
		IdempotentReplay:     data.IdempotentReplay,
		Idempotency:          idempotency,
		DedupReason:          string(data.DedupReason.Or("")),
		DeliveryStatus:       data.DeliveryStatus,
		SMTPResponseCode:     data.SMTPResponseCode,
		SMTPResponseText:     data.SMTPResponseText,
		ScheduledAt:          data.ScheduledAt,
	}
}

// Reply sends an outbound reply to an inbound email.
//
// Calls POST /emails/{id}/reply on the server. Recipients, subject,
// and threading headers are derived server-side from the inbound row
// identified by email.ID. The customer controls the body, optional
// From override, optional attachments, and optional Wait flag.
func (c *Client) Reply(ctx context.Context, email *ReceivedEmail, input ReplyParams) (SendResult, error) {
	var zero SendResult
	if c == nil || c.apiSend == nil {
		return zero, fmt.Errorf("client is not configured")
	}
	if email == nil {
		return zero, fmt.Errorf("email is required")
	}
	if strings.TrimSpace(input.BodyText) == "" && strings.TrimSpace(input.BodyHTML) == "" {
		return zero, fmt.Errorf("reply requires BodyText or BodyHTML")
	}

	emailID, err := uuid.Parse(email.ID)
	if err != nil {
		return zero, fmt.Errorf("invalid email id %q: %w", email.ID, err)
	}

	body := &primitiveapi.ReplyInput{}
	if input.BodyText != "" {
		body.SetBodyText(primitiveapi.NewOptString(input.BodyText))
	}
	if input.BodyHTML != "" {
		body.SetBodyHTML(primitiveapi.NewOptString(input.BodyHTML))
	}
	if input.From != "" {
		body.SetFrom(primitiveapi.NewOptString(input.From))
	}
	if len(input.Attachments) > 0 {
		body.SetAttachments(input.Attachments)
	}
	if input.Wait != nil {
		body.SetWait(primitiveapi.NewOptBool(*input.Wait))
	}

	res, err := c.apiSend.ReplyToEmail(ctx, body, primitiveapi.ReplyToEmailParams{ID: emailID})
	if err != nil {
		return zero, err
	}
	switch v := res.(type) {
	case *primitiveapi.ReplyToEmailOKHeaders:
		return mapSendMailResult(v.Response.Data), nil
	default:
		return zero, mapReplyError(res)
	}
}

func (c *Client) Forward(ctx context.Context, email *ReceivedEmail, input ForwardParams) (SendResult, error) {
	var zero SendResult
	if email == nil {
		return zero, fmt.Errorf("email is required")
	}
	if err := validateForwardParams(input); err != nil {
		return zero, err
	}

	return c.Send(ctx, SendParams{
		From:           firstNonEmpty(input.From, email.ReceivedBy),
		To:             input.To,
		Subject:        firstNonEmpty(input.Subject, email.ForwardSubject),
		BodyText:       buildForwardText(*email, input.BodyText),
		IdempotencyKey: input.IdempotencyKey,
		ScheduledAt:    input.ScheduledAt,
	})
}

func buildForwardText(email ReceivedEmail, intro string) string {
	parts := []string{}
	if strings.TrimSpace(intro) != "" {
		parts = append(parts, strings.TrimSpace(intro), "")
	}

	parts = append(parts,
		"---------- Forwarded message ----------",
		fmt.Sprintf("From: %s", FormatAddress(email.Sender)),
		fmt.Sprintf("To: %s", email.Raw.Email.Headers.To),
		fmt.Sprintf("Subject: %s", email.Subject),
	)
	if email.Raw.Email.Headers.Date != nil {
		parts = append(parts, fmt.Sprintf("Date: %s", *email.Raw.Email.Headers.Date))
	}
	if email.Thread.MessageID != "" {
		parts = append(parts, fmt.Sprintf("Message-ID: %s", email.Thread.MessageID))
	}
	parts = append(parts, "", email.Text)

	return strings.TrimRight(strings.Join(parts, "\n"), "\n")
}

func firstNonEmpty(candidates ...string) string {
	for _, candidate := range candidates {
		if strings.TrimSpace(candidate) != "" {
			return candidate
		}
	}
	return ""
}
